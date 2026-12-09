'use client'

import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { getPlatformContainerLogsAction } from '@/server/orchestrator/platform/container-actions'
import { actionError, type ActionError, type ActionResult } from '@/shared/actions/action-result'
import {
  containerLogTailOptions,
  defaultContainerLogTail,
  readContainerLogTail,
  type ContainerLogTail
} from '@/shared/model/platform/container-log-tail'
import { LogsConsole } from '@/shared/ui/logs/logs-console'
import { formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import type { PlatformContainerLog } from '@/shared/contracts/platform'

/** How often Follow reads the log tail again while the container runs. */
const containerLogFollowIntervalMs = 3_000

type LogRequest = Promise<ActionResult<PlatformContainerLog>>

export const ContainerLogsSection = ({
  containerId,
  containerName,
  running,
  pendingLogs
}: {
  containerId: string
  containerName?: string
  running: boolean
  pendingLogs?: LogRequest
}) => {
  const [refreshRequest, setRefreshRequest] = useState<{ initial: typeof pendingLogs; result: LogRequest }>()
  const [logs, setLogs] = useState<PlatformContainerLog>()
  const [settled, setSettled] = useState<{ request: LogRequest; error?: ActionError }>()
  const [following, setFollowing] = useState(running)
  const [tail, setTail] = useState<ContainerLogTail>(defaultContainerLogTail)
  const request = refreshRequest?.initial === pendingLogs ? (refreshRequest?.result ?? pendingLogs) : pendingLogs

  useEffect(() => {
    if (!request) return
    let active = true
    const complete = (result: ActionResult<PlatformContainerLog>) => {
      if (!active) return
      if (result.ok) setLogs(result.data)
      setSettled({ request, error: result.ok ? undefined : result.error })
    }
    void request.then(complete, () => complete(actionError({ message: 'Could not load container logs.' })))
    return () => {
      active = false
    }
  }, [request])

  const pending = Boolean(request && settled?.request !== request)
  const failure = settled?.request === request ? settled?.error : undefined

  const load = (lines: ContainerLogTail = tail) =>
    setRefreshRequest({ initial: pendingLogs, result: getPlatformContainerLogsAction(containerId, lines) })

  const followTick = useEffectEvent(() => {
    if (!pending) load()
  })

  useEffect(() => {
    if (!following || !running) return
    const timer = setInterval(followTick, containerLogFollowIntervalMs)
    return () => clearInterval(timer)
  }, [following, running])

  return (
    <ContainerLogsContent
      logs={logs}
      failure={failure}
      loading={pending && !logs}
      isRefreshingLogs={pending}
      refreshLogs={
        following && running
          ? undefined
          : () => {
              if (!pending) load()
            }
      }
      downloadName={`${containerName ?? containerId}-logs.txt`}
      controls={
        <ContainerLogsControls
          following={following && running}
          canFollow={running}
          onFollowingChange={setFollowing}
          tail={tail}
          onTailChange={value => {
            setTail(value)
            load(value)
          }}
        />
      }
      following={following && running}
    />
  )
}

const ContainerLogsControls = ({
  following,
  canFollow,
  onFollowingChange,
  tail,
  onTailChange
}: {
  following: boolean
  canFollow: boolean
  onFollowingChange: (value: boolean) => void
  tail: ContainerLogTail
  onTailChange: (value: ContainerLogTail) => void
}) => (
  <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
    <label
      htmlFor='container-logs-follow'
      className='flex items-center gap-2 text-sm text-foreground-muted'
    >
      <Switch
        id='container-logs-follow'
        checked={following}
        disabled={!canFollow}
        onCheckedChange={onFollowingChange}
      />
      Follow
    </label>
    <Select
      value={String(tail)}
      onValueChange={value => onTailChange(readContainerLogTail(Number(value)))}
    >
      <SelectTrigger
        aria-label='Log lines'
        className='h-9 w-fit min-w-36'
      >
        <SelectValue>Last {tail.toLocaleString()} lines</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {containerLogTailOptions.map(option => (
          <SelectItem
            key={option}
            value={String(option)}
          >
            Last {option.toLocaleString()} lines
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>
)

export const ContainerLogsContent = ({
  logs,
  failure,
  isRefreshingLogs = false,
  refreshLogs,
  loading = false,
  controls,
  following = false,
  downloadName
}: {
  logs?: { collectedAt: string; output: string }
  failure?: ActionError
  isRefreshingLogs?: boolean
  refreshLogs?: () => void
  loading?: boolean
  controls?: ReactNode
  following?: boolean
  downloadName?: string
}) => {
  return (
    <PlatformResourceSection
      aria-label='Logs'
      surface='plain'
      className='lg:flex-1'
      contentClassName='gap-4 lg:flex-1'
    >
      {failure ? (
        <Notice
          tone='warning'
          title={failure.status === 413 ? 'Container log tail exceeds the read limit' : 'Could not load container logs'}
          description={
            logs ? 'Showing the last collected log tail. Use Refresh to try again.' : 'Use Refresh to try again.'
          }
        >
          {failure.requestId !== 'local' ? <p>Request ID {failure.requestId}</p> : null}
        </Notice>
      ) : null}
      <LogsConsole
        loading={loading}
        log={logs}
        isRefreshing={isRefreshingLogs}
        refreshResult={{ version: logs, succeeded: !failure }}
        onRefresh={refreshLogs}
        emptyMessage={failure ? 'Log output is unavailable.' : 'No logs returned for this container.'}
        collectedAtPrefix='Collected'
        formatCollectedAt={formatPlatformDate}
        controls={controls}
        status={following ? `Following · every ${containerLogFollowIntervalMs / 1000} s` : undefined}
        downloadName={downloadName}
        followOutput={following}
        className='lg:flex-1 lg:grid-rows-[auto_minmax(12rem,1fr)_auto]'
        outputClassName='max-lg:h-[40dvh] max-lg:min-h-80 max-lg:max-h-[32rem] lg:[contain:size]'
      />
    </PlatformResourceSection>
  )
}
