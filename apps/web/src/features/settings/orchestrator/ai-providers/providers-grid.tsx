import { useMemo, useState } from 'react'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { useAiModelLabels } from '@/shared/ui/ai/use-ai-model-labels'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ProviderBillingIssueBadge } from './provider-billing-issue'
import { ProviderHealthBadge } from './provider-health-badge'
import { ProviderStatusBadge } from './provider-status-badge'
import type { AutomationAiProvider, OpenAiBillingIssue } from '@/shared/contracts/ai-provider'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export const ProvidersGrid = ({
  providers,
  billingIssues,
  busyId,
  selectedIds,
  onSelectedIdsChange,
  onEnableSelected,
  onDisableSelected,
  onDeleteSelected,
  onEdit,
  onDelete,
  loading = false
}: {
  loading?: boolean
  providers: AutomationAiProvider[]
  billingIssues?: ReadonlyMap<string, OpenAiBillingIssue>
  busyId: string | null
  selectedIds: Set<string>
  onSelectedIdsChange: (selectedIds: Set<string>) => void
  onEnableSelected: () => void
  onDisableSelected: () => void
  onDeleteSelected: () => void
  onEdit: (provider: AutomationAiProvider) => void
  onDelete: (provider: AutomationAiProvider) => void
}) => {
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const aiLabels = useAiModelLabels()
  const columns = useMemo<DataGridColumnDef<AutomationAiProvider>[]>(
    () => [
      {
        accessorKey: 'label',
        header: 'Provider',
        size: 260,
        enableHiding: false,
        meta: { compactSlot: 'title', label: 'Provider', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className={`grid min-h-10 min-w-0 content-center ${styles.settingsStack}`}>
            <ResourceLink
              href={`/platform/ai/${encodeURIComponent(row.original.id)}`}
              className='block truncate font-medium'
            >
              {row.original.label}
            </ResourceLink>
            <div className='truncate text-xs text-foreground-muted'>{row.original.id}</div>
          </div>
        )
      },
      {
        accessorKey: 'baseUrl',
        header: 'Connection',
        size: 320,
        meta: { label: 'Connection', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => {
          const { id, baseUrl, kind, billingIssue } = row.original
          const issue = billingIssues ? billingIssues.get(id) : billingIssue
          return (
            <div className='grid min-w-0 gap-1'>
              <span
                className='truncate text-sm'
                title={baseUrl}
              >
                {baseUrl}
              </span>
              <span className='text-xs text-foreground-muted'>{aiLabels.providerKind(kind)}</span>
              {issue ? <ProviderBillingIssueBadge issue={issue} /> : null}
            </div>
          )
        }
      },
      {
        id: 'models',
        header: 'Models',
        size: 220,
        meta: { compactSlot: 'details', label: 'Models', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className='grid gap-1'>
            <span className='text-sm'>{row.original.models.length} configured</span>
            <span className='text-xs text-foreground-muted'>
              {row.original.models.filter(model => model.enabled).length} enabled
            </span>
          </div>
        )
      },
      {
        accessorKey: 'enabled',
        header: 'Status',
        size: 140,
        meta: { compactSlot: 'status', label: 'Status', skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <div className='flex min-h-10 items-center'>
            <ProviderStatusBadge enabled={row.original.enabled} />
          </div>
        )
      },
      {
        id: 'health',
        header: 'Health',
        size: 150,
        meta: { compactSlot: 'details', label: 'Health', skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <div className='flex min-h-10 items-center'>
            <ProviderHealthBadge provider={row.original} />
          </div>
        )
      }
    ],
    [billingIssues, aiLabels]
  )
  const { rows: visibleProviders, searchItems } = useLocalGridSearch(providers, search, provider => ({
    key: provider.id,
    title: provider.label,
    detail: provider.baseUrl,
    keywords: `${provider.label} ${provider.id} ${provider.baseUrl} ${provider.models.map(model => `${model.label} ${model.id}`).join(' ')}`,
    href: `/platform/ai/${encodeURIComponent(provider.id)}`
  }))

  return (
    <Section
      surface='plain'
      title='Providers'
      description='Manage connections, registered models, and defaults for each provider.'
      contentClassName='gap-4'
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'aiProviders',
          placeholder: 'Search AI providers',
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        selection={{
          count: selectedIds.size,
          actions: (
            <>
              <Button
                type='button'
                variant='ghost'
                disabled={busyId === 'bulk'}
                onClick={onEnableSelected}
              >
                Enable selected
              </Button>
              <Button
                type='button'
                variant='ghost'
                disabled={busyId === 'bulk'}
                onClick={onDisableSelected}
              >
                Disable selected
              </Button>
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyId === 'bulk'}
                onClick={onDeleteSelected}
              >
                Delete selected
              </Button>
            </>
          )
        }}
        disabled={loading}
      >
        <DataGrid
          columns={columns}
          data={visibleProviders}
          virtualized={{ fillPage: true, label: 'AI providers', resetKey: search }}
          getRowId={provider => provider.id}
          selection={{ selectedIds, onSelectedIdsChange }}
          minWidth='58rem'
          loading={loading ? { rowCount: 5 } : false}
          emptyState={
            <DataGridEmptyState
              artwork='models'
              artworkSize='page'
              title='No providers configured'
              description='Add a provider to connect your models.'
            />
          }
          rowContextMenu={row => {
            const provider = row.original
            const hasBulkSelection = selectedIds.has(provider.id) && selectedIds.size > 1
            return (
              <>
                {hasBulkSelection ? (
                  <>
                    <ContextMenuItem
                      disabled={busyId === 'bulk'}
                      onSelect={onEnableSelected}
                    >
                      Enable selected ({selectedIds.size})
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={busyId === 'bulk'}
                      onSelect={onDisableSelected}
                    >
                      Disable selected ({selectedIds.size})
                    </ContextMenuItem>
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={busyId === 'bulk'}
                      onSelect={onDeleteSelected}
                    >
                      <IconTrash className='size-4' />
                      Delete selected ({selectedIds.size})
                    </ContextMenuItem>
                  </>
                ) : null}
                <ContextMenuItem onSelect={() => onEdit(provider)}>
                  <IconPencil className='size-4' />
                  Edit
                </ContextMenuItem>
                <ContextMenuItem
                  className='text-danger focus:text-danger'
                  disabled={busyId === provider.id}
                  onSelect={() => onDelete(provider)}
                >
                  <IconTrash className='size-4' />
                  Delete
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
    </Section>
  )
}
