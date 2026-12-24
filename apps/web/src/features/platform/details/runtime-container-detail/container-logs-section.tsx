'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StatusDot } from '@/components/ui/status-dot'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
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
import type { DockerResourceRef, PlatformContainerLog } from '@/shared/contracts/platform'

type LogsTranslator = ReturnType<typeof useTranslations<'platformDetails.container.logs'>>

/** How often Follow reads the log tail again while the container runs. */
const containerLogFollowIntervalMs = 3_000

type LogRequest = Promise<ActionResult<PlatformContainerLog>>

/** Follow reads through a route, not a Server Action, so it never queues ahead of the user's clicks. */
const readContainerLogs = (
  { hostId, id }: DockerResourceRef,
  tail: ContainerLogTail,
  since: ContainerLogWindow
): LogRequest => {
  const query = new URLSearchParams({ host: hostId, tail: String(tail) })
  if (since !== null) query.set('sinceSeconds', String(since))
  return getBff<PlatformContainerLog>(
    `/api/bff/platform/containers/${encodeURIComponent(id)}/logs?${query.toString()}`
  ).then(actionOk, (error: unknown) =>
    // Keep the server's status and reference so the section explains the failure as it did before.
    error instanceof ActionResultError
      ? { ok: false as const, requestId: error.failure.requestId, error: error.failure }
      : actionError({ message: 'Could not load container logs.' })
  )
}

export const ContainerLogsSection = ({
  container,
  containerName,
  running,
  pendingLogs
}: {
  container: DockerResourceRef
  containerName?: string
  running: boolean
  pendingLogs?: LogRequest
}) => {
  const t = useTranslations('platformDetails.container.logs')
  const formatters = useFormatters()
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
    setRefreshRequest({ initial: pendingLogs, result: readContainerLogs(container, lines, since) })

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
      downloadName={`${containerName ?? container.id}-logs.txt`}
      following={live}
      controls={
        <LogsToggleButton
          pressed={live}
          disabled={!running}
          onClick={() => setFollowing(!live)}
        >
          <StatusDot
            tone={live ? 'primary' : 'neutral'}
            size='sm'
            pulse={live}
          />
          {live ? t('following') : t('follow')}
        </LogsToggleButton>
      }
      filters={
        <ContainerLogsFilters
          t={t}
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
      detail={t('detail', { window: windowLabel(t, logWindow), lines: formatters.number(tail) })}
    />
  )
}

const windowKeys: Record<number, 'last15Minutes' | 'lastHour' | 'last24Hours'> = {
  [15 * 60]: 'last15Minutes',
  [60 * 60]: 'lastHour',
  [24 * 60 * 60]: 'last24Hours'
}

const windowLabel = (t: LogsTranslator, logWindow: ContainerLogWindow) => {
  const key = logWindow === null ? undefined : windowKeys[logWindow]
  return key ? t(`windows.${key}`) : t('windows.all')
}

const FilterLabel = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className='flex items-center gap-1.5 text-xs text-foreground-muted'>
    <span aria-hidden>{label}</span>
    {children}
  </span>
)

const ContainerLogsFilters = ({
  t,
  tail,
  logWindow,
  onTailChange,
  onWindowChange
}: {
  t: LogsTranslator
  tail: ContainerLogTail
  logWindow: ContainerLogWindow
  onTailChange: (value: ContainerLogTail) => void
  onWindowChange: (value: ContainerLogWindow) => void
}) => {
  const formatters = useFormatters()

  return (
    <>
      <FilterLabel label={t('since')}>
        <Select
          value={String(logWindow)}
          onValueChange={value => onWindowChange(readContainerLogWindow(value === 'null' ? null : Number(value)))}
        >
          <SelectTrigger
            aria-label={t('windowLabel')}
            className='h-8 w-fit min-w-32'
          >
            <SelectValue>{windowLabel(t, logWindow)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {containerLogWindowOptions.map(option => (
              <SelectItem
                key={String(option.seconds)}
                value={String(option.seconds)}
              >
                {windowLabel(t, option.seconds)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterLabel>
      <FilterLabel label={t('tail')}>
        <Select
          value={String(tail)}
          onValueChange={value => onTailChange(readContainerLogTail(Number(value)))}
        >
          <SelectTrigger
            aria-label={t('linesLabel')}
            className='h-8 w-fit min-w-28'
          >
            <SelectValue>{t('lines', { count: tail, lines: formatters.number(tail) })}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {containerLogTailOptions.map(option => (
              <SelectItem
                key={option}
                value={String(option)}
              >
                {t('lines', { count: option, lines: formatters.number(option) })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterLabel>
    </>
  )
}

/** How long ago the newest line was written, from the log's own timestamps. */
const newestLineAge = (
  t: LogsTranslator,
  formatters: ReturnType<typeof useFormatters>,
  logs?: PlatformContainerLog
) => {
  const newest = logs?.entries.findLast(entry => entry.timestamp)?.timestamp
  if (!logs || !newest) return undefined
  const seconds = Math.max(0, Math.round((Date.parse(logs.collectedAt) - Date.parse(newest)) / 1000))
  if (Number.isNaN(seconds)) return undefined
  return t('newestAge', { age: formatters.uptime(seconds * 1000) })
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
  const t = useTranslations('platformDetails.container.logs')
  const formatters = useFormatters()
  const age = newestLineAge(t, formatters, logs)
  return (
    <Section
      aria-label={t('label')}
      surface='plain'
      className='lg:flex-1'
      contentClassName='gap-3 lg:flex-1'
    >
      {failure ? (
        <Notice
          tone='warning'
          title={failure.status === 413 ? t('tooLarge') : t('loadError')}
          description={logs ? t('showingLastTail') : t('retryHint')}
        >
          {failure.requestId !== 'local' ? <p>{t('requestId', { id: failure.requestId })}</p> : null}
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
          status: [following ? t('following') : t('paused'), age].filter(Boolean).join(' · '),
          detail: detail ?? (logs ? t('collected', { time: formatters.dateTime(logs.collectedAt) }) : undefined)
        }}
        loading={loading}
        log={logs ? { collectedAt: logs.collectedAt, entries: logs.entries } : undefined}
        emptyMessage={failure ? t('unavailable') : t('empty')}
        controls={controls}
        filters={filters}
        className='lg:flex-1'
      />
    </Section>
  )
}
