'use client'

import { useMemo, useState } from 'react'
import { IconActivity, IconPlayerPauseFilled, IconPlayerPlayFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { StateView } from '@/shared/ui/state-view'
import {
  elapsedSeconds,
  processColumns,
  processRows,
  processSortValue,
  type ProcessField,
  type ProcessRow
} from './container-processes-model'
import type { DockerResourceRef, PlatformContainerProcesses } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** How often the open section reads the processes again. */
const processesIntervalMs = 3_000

const columnSizes: Record<ProcessField, number> = {
  command: 480,
  pid: 96,
  parent: 96,
  user: 128,
  cpu: 96,
  memory: 104,
  elapsed: 128
}

const numericFields = new Set<ProcessField | null>(['pid', 'parent', 'cpu', 'memory'])

/** What `ps -ef` and Rebroid's own columns have in common, for the first paint. */
const loadingTitles = ['PID', 'PPID', 'USER', '%CPU', '%MEM', 'ELAPSED', 'COMMAND']

export const ContainerProcessesSection = ({
  container,
  running
}: {
  container: DockerResourceRef
  running: boolean
}) => {
  const t = useTranslations('platformDetails.processes')
  if (!running) {
    return (
      <PlatformResourceSection
        aria-label={t('label')}
        surface='plain'
      >
        <StateView
          kind='not-applicable'
          title={t('notRunning.title')}
          icon={<IconActivity />}
          description={t('notRunning.description')}
        />
      </PlatformResourceSection>
    )
  }
  return <RunningProcesses container={container} />
}

const RunningProcesses = ({ container: { hostId, id } }: { container: DockerResourceRef }) => {
  const failureText = useFailureText()
  const t = useTranslations('platformDetails.processes')
  const [paused, setPaused] = useState(false)
  const { data, error } = usePollingQuery<PlatformContainerProcesses>(
    ['orchestrator', 'containers', hostId, id, 'processes'],
    ({ signal }) =>
      getBff<PlatformContainerProcesses>(
        `/api/bff/platform/containers/${encodeURIComponent(id)}/processes?host=${encodeURIComponent(hostId)}`,
        signal
      ),
    { enabled: !paused, intervalMs: processesIntervalMs }
  )
  return (
    <>
      {error ? (
        <Notice
          tone='warning'
          title={t('loadError')}
          description={failureText.message(error)}
        />
      ) : null}
      {data || !error ? (
        <ContainerProcessesContent
          processes={data}
          paused={paused}
          onPausedChange={setPaused}
        />
      ) : null}
    </>
  )
}

/** The processes, or their placeholder while there are none yet. */
export const ContainerProcessesContent = ({
  processes,
  paused = false,
  onPausedChange
}: {
  processes?: PlatformContainerProcesses
  /** Whether the list stands still, so that a person can read a row before the next reading moves it. */
  paused?: boolean
  onPausedChange?: (paused: boolean) => void
}) => {
  const t = useTranslations('platformDetails.processes')
  const tLive = useTranslations('sharedUi.liveResources')
  const PauseIcon = paused ? IconPlayerPlayFilled : IconPlayerPauseFilled
  const formatters = useFormatters()
  const titles = processes?.titles ?? loadingTitles
  const titleKey = titles.join('\n')
  const rows = useMemo(() => (processes ? processRows(processes) : []), [processes])
  const {
    rows: shown,
    focusRow,
    search
  } = useLocalGridSearch(
    rows,
    row => ({ key: row.id, title: row.values.at(-1) ?? row.id, detail: row.id, keywords: row.values.join(' ') }),
    { live: true }
  )
  const columns = useMemo(
    () =>
      processColumns(titleKey.split('\n')).map(({ id, title, field, index }): DataGridColumnDef<ProcessRow> => {
        const label = field ? t(`columns.${field}`) : title
        const numeric = numericFields.has(field)
        return {
          id,
          accessorFn: row => processSortValue(field, row.values[index] ?? ''),
          header: label,
          size: field ? columnSizes[field] : 128,
          enableHiding: field !== 'command',
          meta: {
            label,
            ...(numeric && { kind: 'number' as const }),
            ...(field === 'command' && { mobile: 'title' as const }),
            ...(field === 'user' && { mobile: 'subtitle' as const }),
            ...(field === 'cpu' && { mobile: 'trailing' as const }),
            skeleton: { kind: 'text', width: field === 'command' ? 'w-[70%]' : 'w-12' }
          },
          cell: ({ row }) => {
            const value = row.original.values[index] ?? ''
            if (field === 'command') return <span className='block truncate font-mono text-xs'>{value}</span>
            if (field === 'cpu' || field === 'memory') return <span className='tabular-nums'>{`${value}%`}</span>
            const seconds = field === 'elapsed' ? elapsedSeconds(value) : null
            return (
              <span className='text-sm tabular-nums text-foreground-muted'>
                {seconds === null ? value : formatters.uptime(seconds * 1000)}
              </span>
            )
          }
        }
      }),
    [formatters, t, titleKey]
  )
  const busiestFirst = columns.some(column => column.id === 'cpu')

  return (
    <Section
      aria-label={t('label')}
      surface='plain'
      contentClassName='gap-3'
    >
      <DataGridWorkspace
        search={{ ...search, scope: 'processes', placeholder: t('searchPlaceholder') }}
        disabled={!processes}
        actions={
          processes ? (
            <>
              <span className='text-sm tabular-nums text-foreground-muted'>{t('count', { count: rows.length })}</span>
              {onPausedChange ? (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => onPausedChange(!paused)}
                >
                  <PauseIcon
                    aria-hidden
                    className='size-4'
                  />
                  {paused ? tLive('resume') : tLive('pause')}
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        <DataGrid
          key={String(busiestFirst)}
          loading={processes ? false : { rowCount: 6 }}
          columns={columns}
          data={shown}
          getRowId={row => row.id}
          focusRow={focusRow}
          minWidth='56rem'
          sorting={busiestFirst ? [{ id: 'cpu', desc: true }] : []}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              title={t('empty.title')}
              description={t('empty.description')}
            />
          }
        />
      </DataGridWorkspace>
    </Section>
  )
}
