'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import {
  ActionResultError,
  actionError,
  actionOk,
  type ActionError,
  type ActionResult
} from '@/shared/actions/action-result'
import {
  containerLogTailOptions,
  containerLogWindowOptions,
  defaultContainerLogTail,
  readContainerLogTail,
  readContainerLogWindow,
  type ContainerLogTail,
  type ContainerLogWindow
} from '@/shared/model/platform/container-log-tail'
import { LogsConsole, LogsToggleButton } from '@/shared/ui/logs/logs-console'
import { formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { formatUptime } from './container-detail-utils'
import type { PlatformContainerLog } from '@/shared/contracts/platform'

/** How often Follow reads the log tail again while the container runs. */
const containerLogFollowIntervalMs = 3_000

type LogRequest = Promise<ActionResult<PlatformContainerLog>>

/** Follow reads through a route, not a Server Action, so it never queues ahead of the user's clicks. */
const readContainerLogs = (containerId: string, tail: ContainerLogTail, since: ContainerLogWindow): LogRequest => {
  const query = new URLSearchParams({ tail: String(tail) })
  if (since !== null) query.set('sinceSeconds', String(since))
  return getBff<PlatformContainerLog>(
    `/api/bff/platform/containers/${encodeURIComponent(containerId)}/logs?${query.toString()}`
  ).then(actionOk, (error: unknown) =>
    // Keep the server's status and reference so the section explains the failure as it did before.
    error instanceof ActionResultError
      ? { ok: false as const, requestId: error.failure.requestId, error: error.failure }
      : actionError({ message: getDisplayErrorMessage(error, 'Could not load container logs.') })
  )
}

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
  const [logWindow, setLogWindow] = useState<ContainerLogWindow>(null)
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

  const load = (lines: ContainerLogTail = tail, since: ContainerLogWindow = logWindow) =>
    setRefreshRequest({ initial: pendingLogs, result: readContainerLogs(containerId, lines, since) })

  useVisibilityAwareInterval({
    enabled: following && running,
    intervalMs: containerLogFollowIntervalMs,
    // Each tick is a Docker log read, so a hidden tab stops following until it is visible again.
    task: () => {
      if (!pending) load()
    }
  })

  const live = following && running
  return (
    <ContainerLogsContent
      logs={logs}
      failure={failure}
      loading={pending && !logs}
      isRefreshingLogs={pending}
      refreshLogs={
        live
          ? undefined
          : () => {
              if (!pending) load()
            }
      }
      downloadName={`${containerName ?? containerId}-logs.txt`}
      following={live}
      controls={
        <LogsToggleButton
          pressed={live}
          disabled={!running}
          onClick={() => setFollowing(!live)}
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              live ? 'bg-primary motion-safe:animate-pulse' : 'bg-foreground-subtle'
            )}
          />
          {live ? 'Following' : 'Follow'}
        </LogsToggleButton>
      }
      filters={
        <ContainerLogsFilters
          tail={tail}
          logWindow={logWindow}
          onTailChange={value => {
            setTail(value)
            load(value, logWindow)
          }}
          onWindowChange={value => {
            setLogWindow(value)
            load(tail, value)
          }}
        />
      }
      detail={`${windowLabel(logWindow)} · last ${tail.toLocaleString()} lines`}
    />
  )
}

const windowLabel = (logWindow: ContainerLogWindow) =>
  logWindow === null
    ? 'All time'
    : (containerLogWindowOptions.find(option => option.seconds === logWindow)?.label ?? 'All time')

const FilterLabel = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className='flex items-center gap-1.5 text-xs text-foreground-muted'>
    <span aria-hidden>{label}</span>
    {children}
  </span>
)

const ContainerLogsFilters = ({
  tail,
  logWindow,
  onTailChange,
  onWindowChange
}: {
  tail: ContainerLogTail
  logWindow: ContainerLogWindow
  onTailChange: (value: ContainerLogTail) => void
  onWindowChange: (value: ContainerLogWindow) => void
}) => (
  <>
    <FilterLabel label='Since'>
      <Select
        value={String(logWindow)}
        onValueChange={value => onWindowChange(readContainerLogWindow(value === 'null' ? null : Number(value)))}
      >
        <SelectTrigger
          aria-label='Log time window'
          className='h-8 w-fit min-w-32'
        >
          <SelectValue>{windowLabel(logWindow)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {containerLogWindowOptions.map(option => (
            <SelectItem
              key={String(option.seconds)}
              value={String(option.seconds)}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterLabel>
    <FilterLabel label='Tail'>
      <Select
        value={String(tail)}
        onValueChange={value => onTailChange(readContainerLogTail(Number(value)))}
      >
        <SelectTrigger
          aria-label='Log lines'
          className='h-8 w-fit min-w-28'
        >
          <SelectValue>{tail.toLocaleString()} lines</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {containerLogTailOptions.map(option => (
            <SelectItem
              key={option}
              value={String(option)}
            >
              {option.toLocaleString()} lines
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterLabel>
  </>
)

/** How long ago the newest line was written, from the log's own timestamps. */
const newestLineAge = (logs?: PlatformContainerLog) => {
  const newest = logs?.entries.findLast(entry => entry.timestamp)?.timestamp
  if (!logs || !newest) return undefined
  const seconds = Math.max(0, Math.round((Date.parse(logs.collectedAt) - Date.parse(newest)) / 1000))
  if (Number.isNaN(seconds)) return undefined
  return `newest ${formatUptime(seconds * 1000)} ago`
}

export const ContainerLogsContent = ({
  logs,
  failure,
  isRefreshingLogs = false,
  refreshLogs,
  loading = false,
  controls,
  filters,
  detail,
  following = false,
  downloadName
}: {
  logs?: PlatformContainerLog
  failure?: ActionError
  isRefreshingLogs?: boolean
  refreshLogs?: () => void
  loading?: boolean
  controls?: ReactNode
  filters?: ReactNode
  detail?: string
  following?: boolean
  downloadName?: string
}) => {
  const age = newestLineAge(logs)
  return (
    <Section
      aria-label='Logs'
      surface='plain'
      className='lg:flex-1'
      contentClassName='gap-3 lg:flex-1'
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
        refresh={{
          refreshing: isRefreshingLogs,
          result: { version: logs, succeeded: !failure },
          onRefresh: refreshLogs
        }}
        output={{ downloadName, follow: following, className: 'max-lg:h-[50dvh] max-lg:min-h-80 lg:[contain:size]' }}
        statusBar={{
          live: following,
          status: [following ? 'Following' : 'Paused', age].filter(Boolean).join(' · '),
          detail: detail ?? (logs ? `Collected ${formatPlatformDate(logs.collectedAt)}` : undefined)
        }}
        loading={loading}
        log={logs ? { collectedAt: logs.collectedAt, entries: logs.entries } : undefined}
        emptyMessage={failure ? 'Log output is unavailable.' : 'No logs returned for this container.'}
        controls={controls}
        filters={filters}
        className='lg:flex-1'
      />
    </Section>
  )
}
