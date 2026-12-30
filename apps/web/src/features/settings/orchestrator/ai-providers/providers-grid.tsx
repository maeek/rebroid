import { useMemo } from 'react'
import { IconPencil, IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { pagePath } from '@/shared/navigation/path'
import { useAiModelLabels } from '@/shared/ui/ai/use-ai-model-labels'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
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
  onEdit,
  onSetEnabled,
  onDelete,
  loading = false
}: {
  loading?: boolean
  providers: AutomationAiProvider[]
  billingIssues?: ReadonlyMap<string, OpenAiBillingIssue>
  busyId: string | null
  onEdit: (provider: AutomationAiProvider) => void
  onSetEnabled: (
    providers: AutomationAiProvider[],
    enabled: boolean,
    deselect: (ids: ReadonlySet<string>) => void
  ) => void
  onDelete: (providers: AutomationAiProvider[]) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.providers')
  const aiLabels = useAiModelLabels()
  const columns = useMemo<DataGridColumnDef<AutomationAiProvider>[]>(
    () => [
      {
        accessorKey: 'label',
        header: t('columns.provider'),
        size: 260,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.provider'), skeleton: { kind: 'stacked', tile: true } },
        cell: ({ row }) => (
          <ResourceNameCell type='aiProvider'>
            <div className={`grid min-h-10 min-w-0 content-center ${styles.settingsStack}`}>
              <ResourceLink
                href={pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: row.original.id })}
                className='block truncate font-medium'
              >
                {row.original.label}
              </ResourceLink>
              <div className='truncate text-xs text-foreground-muted'>{row.original.id}</div>
            </div>
          </ResourceNameCell>
        )
      },
      {
        accessorKey: 'baseUrl',
        header: t('columns.connection'),
        size: 320,
        meta: { label: t('columns.connection'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => {
          const { id, baseUrl, kind, billingIssue } = row.original
          const issue = billingIssues ? billingIssues.get(id) : billingIssue
          return (
            <div className='grid min-w-0 gap-1'>
              <span className='truncate text-sm'>{baseUrl}</span>
              <span className='flex min-w-0 items-center gap-2 text-xs text-foreground-muted'>
                <span className='truncate'>{aiLabels.providerKind(kind)}</span>
                {issue ? <ProviderBillingIssueBadge issue={issue} /> : null}
              </span>
            </div>
          )
        }
      },
      {
        id: 'models',
        header: t('columns.models'),
        size: 220,
        meta: { compactSlot: 'details', label: t('columns.models'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className='grid gap-1'>
            <span className='truncate text-sm'>{t('configured', { count: row.original.models.length })}</span>
            <span className='truncate text-xs text-foreground-muted'>
              {t('enabledCount', { count: row.original.models.filter(model => model.enabled).length })}
            </span>
          </div>
        )
      },
      {
        accessorKey: 'enabled',
        header: t('columns.status'),
        size: 140,
        meta: { compactSlot: 'status', label: t('columns.status'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => <ProviderStatusBadge enabled={row.original.enabled} />
      },
      {
        id: 'health',
        header: t('columns.health'),
        size: 150,
        meta: { compactSlot: 'details', label: t('columns.health'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <div className='flex min-h-10 items-center'>
            <ProviderHealthBadge provider={row.original} />
          </div>
        )
      }
    ],
    [billingIssues, t, aiLabels]
  )
  const { rows: visibleProviders, search } = useAddressGridSearch(providers, provider => ({
    key: provider.id,
    title: provider.label,
    detail: provider.baseUrl,
    keywords: `${provider.label} ${provider.id} ${provider.baseUrl} ${provider.models.map(model => `${model.label} ${model.id}`).join(' ')}`,
    href: pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: provider.id })
  }))

  const { selectedIds, selected, setSelectedIds, deselect } = useRowSelection(visibleProviders)

  return (
    <DataGridWorkspace
      sectionTitle={t('title')}
      search={{
        ...search,
        scope: 'aiProviders',
        placeholder: t('search')
      }}
      selection={{
        count: selected.length,
        bulkActions: [
          {
            id: 'enable',
            icon: IconToggleRight,
            label: t('enableSelected'),
            menuLabel: t('enableSelectedCount', { count: selected.length }),
            disabled: busyId === 'bulk',
            onSelect: () => onSetEnabled(selected, true, deselect)
          },
          {
            id: 'disable',
            icon: IconToggleLeft,
            label: t('disableSelected'),
            menuLabel: t('disableSelectedCount', { count: selected.length }),
            disabled: busyId === 'bulk',
            onSelect: () => onSetEnabled(selected, false, deselect)
          },
          {
            id: 'delete',
            icon: IconTrash,
            label: t('deleteSelected'),
            menuLabel: t('deleteSelectedCount', { count: selected.length }),
            tone: 'danger',
            disabled: busyId === 'bulk',
            onSelect: () => onDelete(selected)
          }
        ]
      }}
      disabled={loading}
    >
      <DataGrid
        columns={columns}
        data={visibleProviders}
        virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search.applied }}
        getRowId={provider => provider.id}
        selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
        minWidth='58rem'
        loading={loading ? { rowCount: 5 } : false}
        emptyState={
          <DataGridEmptyState
            artwork='models'
            artworkSize='page'
            title={t('emptyTitle')}
            description={t('emptyDescription')}
          />
        }
        rowContextMenu={row => {
          const provider = row.original
          return (
            <>
              <ContextMenuItem onSelect={() => onEdit(provider)}>
                <IconPencil className='size-4' />
                {t('edit')}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busyId !== null}
                onSelect={() => onSetEnabled([provider], !provider.enabled, deselect)}
              >
                {provider.enabled ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
                {provider.enabled ? t('disable') : t('enable')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={busyId === provider.id}
                onSelect={() => onDelete([provider])}
              >
                <IconTrash className='size-4' />
                {t('delete')}
              </ContextMenuItem>
            </>
          )
        }}
      />
    </DataGridWorkspace>
  )
}
