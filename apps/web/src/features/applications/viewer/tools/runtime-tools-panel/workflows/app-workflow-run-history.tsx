'use client'

import { useState, type ReactNode } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { usePhoneViewport } from '@/hooks/use-phone-viewport'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { runTriggerLabel } from '@/shared/model/workflow-run-draft'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridPagination } from '@/shared/ui/data-grid/data-grid-pagination'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAppendedPages } from '@/shared/ui/data-grid/use-appended-pages'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { workflowRunDuration, workflowRunTriggerLabels, type WorkflowTranslator } from './app-workflow-run-presentation'
import type { Locale } from '@/i18n/locales'
import type {
  ApplicationWorkflowRunPage,
  ApplicationWorkflowRunRow
} from '@/shared/contracts/application-workflow-history'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { Route } from 'next'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const pageSize = 25

const runColumns = (
  t: WorkflowTranslator,
  locale: Locale,
  href: (id: string) => Route,
  onOpen: (id: string) => void
): DataGridColumnDef<ApplicationWorkflowRunRow>[] => [
  {
    id: 'workflow',
    header: t('history.columns.workflow'),
    size: 210,
    enableHiding: false,
    meta: { compactSlot: 'title', label: t('history.columns.workflow'), skeleton: { kind: 'stacked' } },
    cell: ({ row: { original: run } }) => (
      <div className={`grid gap-1 ${styles.settingsStack}`}>
        <ResourceLink
          href={href(run.id)}
          data-workflow-run={run.id}
          className='w-fit font-medium'
          onNavigate={event => {
            event.preventDefault()
            onOpen(run.id)
          }}
        >
          {run.automationName ?? t('deletedWorkflow')}
        </ResourceLink>
        <span className='text-xs text-foreground-muted'>{t('history.run', { id: run.id.slice(0, 8) })}</span>
      </div>
    )
  },
  {
    id: 'status',
    header: t('history.columns.status'),
    size: 144,
    minSize: 136,
    meta: {
      compactSlot: 'status',
      label: t('history.columns.status'),
      skeleton: { kind: 'badge' },
      cellContentClassName: 'whitespace-nowrap'
    },
    cell: ({ row }) => (
      <AutomationRunStatusBadge
        appearance='dot'
        runId={row.original.id}
        status={row.original.status}
        className='whitespace-nowrap'
      />
    )
  },
  {
    id: 'time',
    header: t('history.columns.time'),
    size: 148,
    meta: { compactSlot: 'details', label: t('history.columns.time'), skeleton: { kind: 'stacked' } },
    cell: ({ row: { original: run } }) => <DataGridTime value={run.startedAt ?? run.createdAt} />
  },
  {
    id: 'trigger',
    header: t('history.columns.trigger'),
    size: 94,
    meta: { compactSlot: 'details', label: t('history.columns.trigger'), skeleton: { kind: 'text', width: 'w-16' } },
    cell: ({ row }) => runTriggerLabel(row.original, workflowRunTriggerLabels(t))
  },
  {
    id: 'duration',
    header: t('history.columns.duration'),
    size: 88,
    meta: {
      compactSlot: 'details',
      label: t('history.columns.duration'),
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-12' }
    },
    cell: ({ row: { original: run } }) => (
      <span className='tabular-nums'>{workflowRunDuration(run.startedAt, run.completedAt, locale)}</span>
    )
  }
]

export function AppWorkflowRunHistory({
  endpoint,
  enabled = true,
  loading = false,
  launch,
  tools,
  href,
  onOpen
}: {
  endpoint?: string
  enabled?: boolean
  loading?: boolean
  launch: ReactNode
  /** Further icon actions shown before the refresh button, such as the step tools. */
  tools?: ReactNode
  href: (id: string) => Route
  onOpen: (id: string) => void
}) {
  const t = useTranslations('viewer.workflows')
  const formatters = useFormatters()
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const queryClient = useQueryClient()
  const runsPage = (pageIndex: number) => ({
    queryKey: ['application-workflow-runs', endpoint, pageIndex, pageSize, search],
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      const params = new URLSearchParams({ page: String(pageIndex), pageSize: String(pageSize), q: search })
      return getBff<ApplicationWorkflowRunPage>(`${endpoint}?${params}`, signal)
    }
  })
  const { refetchInterval, ...liveOptions } = useLiveQueryOptions(['runs'], 5_000)
  const query = useQuery({
    ...runsPage(page),
    ...liveOptions,
    enabled: Boolean(endpoint && enabled && !loading),
    refetchInterval: current => {
      const runs = current.state.data?.items
      if (!runs || current.state.error) return false
      return runs.some(run => isActiveRunStatus(run.status)) ? refetchInterval : Math.max(refetchInterval, 15_000)
    },
    retry: false
  })
  const pending = loading || query.isLoading
  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0
  // Phones load later pages as the list scrolls instead of paging.
  const pages = useAppendedPages({
    enabled: usePhoneViewport() && Boolean(endpoint && enabled && !loading),
    queryKey: ['application-workflow-runs', endpoint, search],
    firstPage: items,
    pageIndex: page,
    pageSize,
    total,
    getId: run => run.id,
    fetchPage: (pageIndex, signal) => runsPage(pageIndex).queryFn({ signal }),
    itemLabel: t('history.itemLabel')
  })
  const error = query.error
  const searchHit = (run: ApplicationWorkflowRunRow) => ({
    key: run.id,
    title: run.automationName ?? t('deletedWorkflow'),
    detail: t('history.searchDetail', { id: run.id, status: run.status }),
    open: () => onOpen(run.id)
  })

  const { refreshing, refresh, refreshResult } = useRefreshAction(async () => (await query.refetch()).isSuccess)

  return (
    <Section
      title={t('history.title')}
      surface='plain'
      actions={
        <>
          {tools}
          <PlatformPageRefreshButton
            className='max-sm:size-(--page-header-control-visual-size) max-sm:min-w-(--page-header-control-visual-size)'
            isRefreshing={refreshing || query.isRefetching}
            refreshResult={refreshResult}
            disabled={pending}
            onRefresh={() => void refresh()}
          />
          {launch}
        </>
      }
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          placeholder: t('history.searchPlaceholder'),
          scope: 'deviceRunHistory',
          items: () => pages.rows.map(searchHit),
          remoteItems: async (q, signal) => {
            if (!endpoint || !enabled || loading) return []
            const searchParams = new URLSearchParams({ page: '0', pageSize: '8', q })
            const matches = await getBff<ApplicationWorkflowRunPage>(`${endpoint}?${searchParams}`, signal)
            return matches.items.map(searchHit)
          },
          onChange: value => setSearchDraft(cutText(value, 200)),
          onSubmit: value => {
            setSearch(value.trim())
            setPage(0)
          }
        }}
        disabled={loading}
        notice={
          error && query.data ? (
            <Notice
              tone='warning'
              title={t('history.refreshFailed')}
            />
          ) : undefined
        }
      >
        <DataGrid
          columns={runColumns(t, formatters.locale, href, onOpen)}
          data={pages.rows}
          loadMore={pages.loadMore}
          getRowId={run => run.id}
          minWidth='36rem'
          loading={pending}
          pageIndex={page}
          pageSize={pageSize}
          totalItems={total}
          emptyState={
            error && !query.data ? (
              <StateView
                scope='grid'
                kind='error'
                title={t('history.loadFailed')}
                description={error.message}
              />
            ) : (
              <DataGridEmptyState
                artwork='workflow'
                title={t('history.emptyTitle')}
                description={t('history.emptyDescription')}
              />
            )
          }
        />
        {!pages.loadMore && (pending || total > 0 || page > 0) ? (
          <DataGridPagination
            loading={pending}
            pageIndex={page}
            pageSize={pageSize}
            totalItems={total}
            onPageIndexChange={setPage}
            onPrefetchPage={pageIndex => {
              // Repeated hovers reuse a recent fetch; opening the page still refreshes it in the background.
              if (endpoint && enabled && !loading)
                void queryClient.prefetchQuery({ ...runsPage(pageIndex), staleTime: 15_000 })
            }}
          />
        ) : null}
      </DataGridWorkspace>
    </Section>
  )
}
