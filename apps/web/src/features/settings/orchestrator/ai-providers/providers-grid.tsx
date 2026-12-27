import { useMemo, useState } from 'react'
import { IconPencil, IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { pagePath } from '@/shared/navigation/path'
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
  onSetEnabled,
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
  onSetEnabled: (provider: AutomationAiProvider, enabled: boolean) => void
  onDelete: (provider: AutomationAiProvider) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.providers')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const aiLabels = useAiModelLabels()
  const columns = useMemo<DataGridColumnDef<AutomationAiProvider>[]>(
    () => [
      {
        accessorKey: 'label',
        header: t('columns.provider'),
        size: 260,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.provider'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className={`grid min-h-10 min-w-0 content-center ${styles.settingsStack}`}>
            <ResourceLink
              href={pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: row.original.id })}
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
        cell: ({ row }) => (
          <div className='flex min-h-10 items-center'>
            <ProviderStatusBadge enabled={row.original.enabled} />
          </div>
        )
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
  const { rows: visibleProviders, searchItems } = useLocalGridSearch(providers, search, provider => ({
    key: provider.id,
    title: provider.label,
    detail: provider.baseUrl,
    keywords: `${provider.label} ${provider.id} ${provider.baseUrl} ${provider.models.map(model => `${model.label} ${model.id}`).join(' ')}`,
    href: pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: provider.id })
  }))

  return (
    <DataGridWorkspace
      sectionTitle={t('title')}
      search={{
        value: searchDraft,
        applied: search,
        scope: 'aiProviders',
        placeholder: t('search'),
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
              {t('enableSelected')}
            </Button>
            <Button
              type='button'
              variant='ghost'
              disabled={busyId === 'bulk'}
              onClick={onDisableSelected}
            >
              {t('disableSelected')}
            </Button>
            <Button
              type='button'
              variant='danger-ghost'
              disabled={busyId === 'bulk'}
              onClick={onDeleteSelected}
            >
              {t('deleteSelected')}
            </Button>
          </>
        )
      }}
      disabled={loading}
    >
      <DataGrid
        columns={columns}
        data={visibleProviders}
        virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search }}
        getRowId={provider => provider.id}
        selection={{ selectedIds, onSelectedIdsChange }}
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
          const hasBulkSelection = selectedIds.has(provider.id) && selectedIds.size > 1
          return (
            <>
              {hasBulkSelection ? (
                <>
                  <ContextMenuItem
                    disabled={busyId === 'bulk'}
                    onSelect={onEnableSelected}
                  >
                    {t('enableSelectedCount', { count: selectedIds.size })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={busyId === 'bulk'}
                    onSelect={onDisableSelected}
                  >
                    {t('disableSelectedCount', { count: selectedIds.size })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    variant='danger'
                    disabled={busyId === 'bulk'}
                    onSelect={onDeleteSelected}
                  >
                    <IconTrash className='size-4' />
                    {t('deleteSelectedCount', { count: selectedIds.size })}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              <ContextMenuItem onSelect={() => onEdit(provider)}>
                <IconPencil className='size-4' />
                {t('edit')}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busyId !== null}
                onSelect={() => onSetEnabled(provider, !provider.enabled)}
              >
                {provider.enabled ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
                {provider.enabled ? t('disable') : t('enable')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={busyId === provider.id}
                onSelect={() => onDelete(provider)}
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
