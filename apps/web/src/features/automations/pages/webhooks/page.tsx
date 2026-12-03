'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { StatusBadge } from '@/components/ui/status-badge'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { CreateWebhookDialog } from './endpoint-actions'
import { useWebhookActions } from './use-webhook-actions'
import { webhookHref } from './webhook-href'
import { useWebhookStatusTime, webhookStatus } from './webhook-status'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'
import type { ColumnDef } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const webhookColumns = (now: number): ColumnDef<WebhookEndpointSummary>[] => [
  {
    accessorKey: 'name',
    header: 'Webhook',
    size: 280,
    enableHiding: false,
    meta: {
      label: 'Webhook',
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
    header: 'Status',
    size: 120,
    meta: { label: 'Status', compactSlot: 'status', skeleton: { kind: 'badge' } },
    cell: ({ row: { original } }) => {
      const status = webhookStatus(original, now)
      return <StatusBadge tone={status === 'Enabled' ? 'success' : 'neutral'}>{status}</StatusBadge>
    }
  },
  {
    accessorKey: 'listenerCount',
    header: 'Listeners',
    size: 100,
    meta: {
      label: 'Listeners',
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-8' }
    },
    cell: ({ row: { original } }) => <span className='tabular-nums'>{original.listenerCount}</span>
  },
  {
    accessorKey: 'lastTriggeredAt',
    header: 'Last triggered',
    size: 180,
    meta: { label: 'Last triggered', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
    cell: ({ row: { original } }) =>
      original.lastTriggeredAt ? (
        <DateTimeValue
          compact
          value={original.lastTriggeredAt}
        />
      ) : (
        <span className='text-xs text-foreground-muted'>No recorded delivery</span>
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
  const router = useRouter()
  const now = useWebhookStatusTime(endpoints)
  const columns = useMemo(() => webhookColumns(now), [now])
  const grid = useRef<HTMLDivElement>(null)
  const menuTrigger = useRef<HTMLElement | null>(null)
  const { actionsFor, dialogs } = useWebhookActions(enabled, () =>
    menuTrigger.current?.isConnected
      ? menuTrigger.current
      : grid.current?.querySelector<HTMLInputElement>('input[type="search"]')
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
        webhookStatus(endpoint, now).toLowerCase().includes(query)
    )
  }, [endpoints, now, query])

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: 'Automations' }}
        title='Webhooks'
        description='Receive an event and start the workflows subscribed to it.'
        actions={<CreateWebhookDialog disabled={!enabled || loading} />}
      />
      <PageContent className='pt-2'>
        <div
          ref={grid}
          onContextMenuCapture={event => {
            if (event.target instanceof Element)
              menuTrigger.current = event.target.closest<HTMLElement>('button, a, tr')
          }}
        >
          <DataGridWorkspace
            search={search}
            appliedSearch={appliedSearch}
            searchPlaceholder='Search webhooks'
            onSearchChange={setSearch}
            onSearch={setAppliedSearch}
            disabled={loading}
          >
            <DataGrid
              columns={columns}
              data={visible}
              getRowId={endpoint => endpoint.id}
              rowActivation={{
                getLabel: endpoint => `Open ${endpoint.name}`,
                onActivate: endpoint => router.push(webhookHref(endpoint.id))
              }}
              rowContextMenu={({ original }) => (
                <>
                  <ContextMenuItem onSelect={() => router.push(webhookHref(original.id))}>Open editor</ContextMenuItem>
                  {actionsFor(original).map(action => (
                    <ContextMenuItem
                      key={action.label}
                      disabled={action.disabled}
                      variant={action.danger ? 'danger' : 'default'}
                      onSelect={action.select}
                    >
                      {action.label}
                    </ContextMenuItem>
                  ))}
                </>
              )}
              virtualized={{ fillPage: true, label: 'Webhooks', resetKey: query }}
              minWidth='42rem'
              loading={loading}
              emptyState={
                <DataGridEmptyState
                  artwork='workflow'
                  artworkSize='page'
                  headingLevel={2}
                  title='No webhooks yet'
                  description={
                    enabled
                      ? 'Create a webhook to connect an event source to your workflows.'
                      : 'Workflows are disabled.'
                  }
                />
              }
            />
          </DataGridWorkspace>
        </div>
        {dialogs}
      </PageContent>
    </StandardPage>
  )
}

export const WebhooksPageSkeleton = () => (
  <WebhooksPage
    endpoints={[]}
    enabled={false}
    loading
  />
)
