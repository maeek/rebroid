'use client'

import { useMemo, useRef, useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { TriggerTypeNavigation } from '../../automations-page/shared/trigger-type-navigation'
import { WorkflowListRefresh } from '../../automations-page/shared/workflow-list-refresh'
import { CreateWebhookDialog } from './endpoint-actions'
import { useWebhookActions } from './use-webhook-actions'
import { useWebhookBulkActions } from './use-webhook-bulk-actions'
import { webhookHref } from './webhook-href'
import { useWebhookStateLabel, useWebhookStatusTime, webhookState, type WebhookState } from './webhook-status'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

type ColumnText = {
  t: ReturnType<typeof useTranslations<'automationPages.webhooks'>>
  stateLabel: (state: WebhookState) => string
}

const webhookColumns = (now: number, { t, stateLabel }: ColumnText): DataGridColumnDef<WebhookEndpointSummary>[] => [
  {
    accessorKey: 'name',
    header: t('columns.webhook'),
    size: 280,
    enableHiding: false,
    meta: {
      label: t('columns.webhook'),
      compactSlot: 'title',
      skeleton: { kind: 'text', width: 'w-3/4' }
    },
    cell: ({ row: { original } }) => (
      <ResourceLink
        href={webhookHref(original.id)}
        prefetch={false}
        title={original.name}
        className={`max-w-full truncate font-medium ${styles.settingsTouchTarget}`}
      >
        {original.name}
      </ResourceLink>
    )
  },
  {
    accessorKey: 'enabled',
    header: t('columns.status'),
    size: 120,
    meta: { label: t('columns.status'), compactSlot: 'status', skeleton: { kind: 'badge' } },
    cell: ({ row: { original } }) => {
      const state = webhookState(original, now)
      return <DataGridStatus tone={state === 'enabled' ? 'success' : 'neutral'}>{stateLabel(state)}</DataGridStatus>
    }
  },
  {
    accessorKey: 'listenerCount',
    header: t('columns.listeners'),
    size: 100,
    meta: {
      label: t('columns.listeners'),
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-8' }
    },
    cell: ({ row: { original } }) => <span className='tabular-nums'>{original.listenerCount}</span>
  },
  {
    accessorKey: 'lastTriggeredAt',
    header: t('columns.lastTriggered'),
    size: 180,
    meta: {
      label: t('columns.lastTriggered'),
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text' }
    },
    cell: ({ row: { original } }) =>
      original.lastTriggeredAt ? (
        <DataGridTime value={original.lastTriggeredAt} />
      ) : (
        <span className='text-xs text-foreground-muted'>{t('columns.noDelivery')}</span>
      )
  }
]

export function WebhooksPage({
  endpoints,
  enabled,
  loading = false
}: {
  endpoints: WebhookEndpointSummary[]
  enabled: boolean
  loading?: boolean
}) {
  const t = useTranslations('automationPages')
  const tw = useTranslations('automationPages.webhooks')
  const stateLabel = useWebhookStateLabel()
  const router = useRouter()
  const now = useWebhookStatusTime(endpoints)
  const columns = useMemo(() => webhookColumns(now, { t: tw, stateLabel }), [now, tw, stateLabel])
  const grid = useRef<HTMLDivElement>(null)
  const menuTrigger = useRef<HTMLElement | null>(null)
  const { actionsFor, dialogs } = useWebhookActions(enabled, () =>
    menuTrigger.current?.isConnected
      ? menuTrigger.current
      : grid.current
          ?.closest('main')
          ?.querySelector<HTMLButtonElement>('[data-workspace-search-trigger], [data-slot="data-grid-toolbar"] button')
  )
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const query = appliedSearch.trim().toLowerCase()
  const visible = useMemo(() => {
    if (!query) return endpoints
    return endpoints.filter(
      endpoint =>
        endpoint.name.toLowerCase().includes(query) ||
        endpoint.id.toLowerCase().includes(query) ||
        stateLabel(webhookState(endpoint, now)).toLowerCase().includes(query)
    )
  }, [endpoints, now, query, stateLabel])
  const bulk = useWebhookBulkActions(visible, enabled)
  const bulkDisabled = loading || bulk.pending !== null

  const empty = !loading && endpoints.length === 0 && !query
  return (
    <DataGridWorkspace
      renderPage={(toolbar, content) => (
        <StandardPage gridToolbar>
          <CompactPageHeader
            section={{ label: t('sections.automations') }}
            title={t('routes.webhooks')}
            description={tw('list.description')}
            breadcrumbTools={toolbar}
            actions={
              <>
                <CreateWebhookDialog disabled={!enabled || loading} />
              </>
            }
          />
          <PageContent>
            <TriggerTypeNavigation page='webhooks' />
            {content}
            {dialogs}
            {bulk.confirmDialog}
          </PageContent>
        </StandardPage>
      )}
      search={{
        value: search,
        applied: appliedSearch,
        placeholder: tw('list.search'),
        scopeLabel: t('routes.webhooks'),
        items: () =>
          endpoints.map(endpoint => ({
            key: endpoint.id,
            title: endpoint.name,
            detail: stateLabel(webhookState(endpoint, now)),
            keywords: endpoint.id,
            href: webhookHref(endpoint.id)
          })),
        onChange: setSearch,
        onSubmit: setAppliedSearch
      }}
      selection={{
        count: bulk.selected.length,
        actions: (
          <>
            <MutationButton
              size='sm'
              variant='ghost'
              disabled={bulkDisabled || !bulk.canEnable}
              pending={bulk.pending === 'enable'}
              pendingLabel={tw('bulk.enabling')}
              onClick={bulk.enableSelected}
            >
              {tw('bulk.enable')}
            </MutationButton>
            <MutationButton
              size='sm'
              variant='ghost'
              disabled={bulkDisabled || !bulk.canDisable}
              pending={bulk.pending === 'disable'}
              pendingLabel={tw('bulk.disabling')}
              onClick={bulk.requestDisableSelected}
            >
              {tw('bulk.disable')}
            </MutationButton>
            <Button
              size='sm'
              variant='danger-ghost'
              disabled={bulkDisabled}
              onClick={bulk.requestDeleteSelected}
            >
              <IconTrash className='size-4' />
              {tw('bulk.delete')}
            </Button>
          </>
        )
      }}
      disabled={loading}
      refresh={
        <WorkflowListRefresh
          label={tw('list.refresh')}
          version={endpoints}
          disabled={loading}
        />
      }
    >
      {empty ? (
        <DataGridEmptyState
          artwork='workflow'
          artworkSize='page'
          headingLevel={2}
          title={tw('list.emptyTitle')}
          description={enabled ? tw('list.emptyDescription') : tw('list.workflowsDisabled')}
        />
      ) : (
        <div
          ref={grid}
          onContextMenuCapture={event => {
            if (event.target instanceof Element)
              menuTrigger.current = event.target.closest<HTMLElement>('button, a, tr')
          }}
        >
          <DataGrid
            columns={columns}
            data={visible}
            getRowId={endpoint => endpoint.id}
            rowActivation={{
              getLabel: endpoint => tw('list.open', { name: endpoint.name }),
              onActivate: endpoint => router.push(webhookHref(endpoint.id))
            }}
            selection={{
              selectedIds: bulk.selectedIds,
              onSelectedIdsChange: bulk.setSelectedIds,
              disabled: bulkDisabled
            }}
            rowContextMenu={({ original }) => (
              <>
                {bulk.selectedIds.has(original.id) && bulk.selected.length > 1 ? (
                  <>
                    <ContextMenuItem
                      disabled={bulkDisabled || !bulk.canEnable}
                      onSelect={bulk.enableSelected}
                    >
                      {tw('bulk.enableSelected', { count: bulk.selected.length })}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={bulkDisabled || !bulk.canDisable}
                      onSelect={bulk.requestDisableSelected}
                    >
                      {tw('bulk.disableSelected', { count: bulk.selected.length })}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={bulkDisabled}
                      variant='danger'
                      onSelect={bulk.requestDeleteSelected}
                    >
                      <IconTrash className='size-4' />
                      {tw('bulk.deleteSelected', { count: bulk.selected.length })}
                    </ContextMenuItem>
                  </>
                ) : null}
                <ContextMenuItem onSelect={() => router.push(webhookHref(original.id))}>
                  {tw('list.openEditor')}
                </ContextMenuItem>
                {actionsFor(original).map(action => (
                  <ContextMenuItem
                    key={action.id}
                    disabled={action.disabled || bulkDisabled}
                    variant={action.danger ? 'danger' : 'default'}
                    onSelect={action.select}
                  >
                    {action.label}
                  </ContextMenuItem>
                ))}
              </>
            )}
            virtualized={{ fillPage: true, label: t('routes.webhooks'), resetKey: query }}
            minWidth='42rem'
            loading={loading}
          />
        </div>
      )}
    </DataGridWorkspace>
  )
}

export const WebhooksPageSkeleton = () => (
  <WebhooksPage
    endpoints={[]}
    enabled={false}
    loading
  />
)
