import { useMemo, useState } from 'react'
import { IconDownload, IconPlus, IconSettings, IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ProviderHealthBadge } from './provider-health-badge'
import { ProviderModelAddDialog } from './provider-model-add-dialog'
import { ProviderModelDownloadStatus } from './provider-model-download'
import { ProviderModelSettingsDialog } from './provider-model-settings-dialog'
import { modelPurposeText } from './provider-model-usage'
import { findProviderModelSettingsRow, selectedProviderModelIndexes } from './provider-models-grid-model'
import type { AutomationAiProviderModelRole, ProviderModelRow } from './provider-form-model'
import type {
  AutomationAiProvider,
  AutomationAiProviderModel,
  AutomationAiProviderModelDownload,
  AutomationAiProviderRemoteModel
} from '@/shared/contracts/ai-provider'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

type ProviderModelsGridProps = {
  initialProvider: AutomationAiProvider
  modelRows: ProviderModelRow[]
  onAddModel: (modelId: string, label?: string, roles?: AutomationAiProviderModelRole[]) => boolean | Promise<boolean>
  onBulkRemoveModels: (indexes: number[]) => void
  onBulkUpdateModels: (indexes: number[], patch: Partial<AutomationAiProviderModel>) => void
  onDownloadModel: (modelId: string, label?: string) => Promise<void>
  onRemoveModel: (index: number) => void
  onUpdateModel: (index: number, patch: Partial<AutomationAiProviderModel>) => void
  isDownloadingModel: boolean
  isLoadingRemoteModels: boolean
  modelDownloads: Record<string, AutomationAiProviderModelDownload>
  downloadLookup?: 'loading' | 'failed' | 'ready'
  onRetryDownloadLookup?: () => void
  remoteModels: AutomationAiProviderRemoteModel[]
  remoteModelsError: string | null
  onLoadRemoteModels: () => void | Promise<void>
  disabled?: boolean
  hasUnsavedChanges?: boolean
  loading?: boolean
}

export const ProviderModelsGrid = ({
  initialProvider,
  modelRows,
  onAddModel,
  onBulkRemoveModels,
  onBulkUpdateModels,
  onDownloadModel,
  onRemoveModel,
  onUpdateModel,
  isDownloadingModel,
  isLoadingRemoteModels,
  modelDownloads,
  downloadLookup,
  onRetryDownloadLookup,
  remoteModels,
  remoteModelsError,
  onLoadRemoteModels,
  disabled = false,
  hasUnsavedChanges = false,
  loading = false
}: ProviderModelsGridProps) => {
  const t = useTranslations('settingsOrchestrator.ai')
  const purposeLabels = useMemo(
    () => ({
      purpose: (role: AutomationAiProviderModelRole) => t(`purposes.${role}.label`),
      none: t('purposes.none')
    }),
    [t]
  )
  const selectableRows = useMemo(() => modelRows.map(row => ({ id: row.rowId })), [modelRows])
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(selectableRows)
  const [settingsRowId, setSettingsRowId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const selectedIndexes = selectedProviderModelIndexes(modelRows, selectedIds)
  const settingsRow = findProviderModelSettingsRow(modelRows, settingsRowId)
  const setSelectedEnabled = (enabled: boolean) => {
    onBulkUpdateModels(selectedIndexes, { enabled })
    clearSelection()
  }
  const removeSelected = () => {
    onBulkRemoveModels(selectedIndexes)
    clearSelection()
  }
  const columns = useMemo<DataGridColumnDef<ProviderModelRow>[]>(
    () => [
      {
        accessorKey: 'label',
        header: t('models.columns.model'),
        size: 320,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          label: t('models.columns.model'),
          // Room for the mark of an unsaved change before the name.
          cellContentClassName: 'lg:ps-3',
          skeleton: { kind: 'stacked' }
        },
        cell: ({ row: { original: model } }) => (
          <div className={`grid min-w-0 gap-1 ${styles.settingsStack}`}>
            <Button
              type='button'
              variant='link'
              className='h-auto justify-start p-0 text-left'
              disabled={disabled}
              onClick={() => setSettingsRowId(model.rowId)}
            >
              <DraftFieldLabel
                modified={
                  !fieldValuesEqual(
                    editableModelSettings(model),
                    editableModelSettings(initialProvider.models.find(saved => saved.id === model.id))
                  )
                }
              >
                <span className='block truncate'>{model.label || model.id}</span>
              </DraftFieldLabel>
            </Button>
            <span className='truncate font-mono text-xs text-foreground-muted'>{model.id}</span>
          </div>
        )
      },
      {
        id: 'purposes',
        header: t('models.columns.purposes'),
        size: 260,
        meta: {
          compactSlot: 'details',
          label: t('models.columns.purposes'),
          skeleton: { kind: 'text', width: 'w-44' }
        },
        cell: ({ row }) => (
          <span className='truncate text-sm'>{modelPurposeText(row.original.roles, purposeLabels)}</span>
        )
      },
      {
        accessorKey: 'enabled',
        header: t('models.columns.enabled'),
        size: 88,
        meta: { compactSlot: 'control', label: t('models.columns.enabled'), skeleton: { kind: 'text', width: 'w-10' } },
        cell: ({ row }) => (
          <Switch
            checked={row.original.enabled}
            disabled={disabled}
            aria-label={t(row.original.enabled ? 'models.disable' : 'models.enable', {
              name: row.original.label || row.original.id
            })}
            onCheckedChange={enabled => onUpdateModel(row.original.index, { enabled })}
          />
        )
      },
      {
        id: 'health',
        header: t('models.columns.health'),
        size: 180,
        meta: { compactSlot: 'details', label: t('models.columns.health'), skeleton: { kind: 'badge' } },
        cell: ({ row }) =>
          modelDownloads[row.original.id] ? (
            <ProviderModelDownloadStatus download={modelDownloads[row.original.id]} />
          ) : (
            <ProviderHealthBadge
              provider={initialProvider}
              modelId={row.original.id}
              disabled={disabled || hasUnsavedChanges}
            />
          )
      }
    ],
    [disabled, hasUnsavedChanges, initialProvider, modelDownloads, onUpdateModel, purposeLabels, t]
  )
  const {
    rows: visibleRows,
    searchItems,
    focusRow
  } = useLocalGridSearch(
    modelRows,
    search,
    model => ({
      key: model.rowId,
      title: model.label || model.id,
      detail: [model.id, modelPurposeText(model.roles, purposeLabels)].filter(Boolean).join(' · '),
      keywords: `${model.id} ${model.label} ${modelPurposeText(model.roles, purposeLabels)}`
    }),
    () => {
      setSearch('')
      setSearchDraft('')
    }
  )

  const unconfiguredDownloads = Object.values(modelDownloads).filter(
    download => !modelRows.some(model => model.id === download.modelId)
  )

  const statusMessages = (
    <>
      {hasUnsavedChanges ? <p className='text-sm text-foreground-muted'>{t('models.saveFirst')}</p> : null}
      {downloadLookup === 'loading' ? (
        <p
          role='status'
          className='text-sm text-foreground-muted'
        >
          {t('models.checkingDownloads')}
        </p>
      ) : null}
      {downloadLookup === 'failed' ? (
        <Notice
          tone='warning'
          title={t('models.downloadsFailed')}
          retry={{ onRetry: () => onRetryDownloadLookup?.() }}
        />
      ) : null}
      {unconfiguredDownloads.length ? (
        <ul
          aria-label={t('models.downloads')}
          className='grid gap-2'
        >
          {unconfiguredDownloads.map(download => (
            <li
              key={download.id}
              className='flex flex-wrap items-start justify-between gap-3 py-2'
            >
              <p className='min-w-0 break-all text-sm font-medium'>{download.modelId}</p>
              <ProviderModelDownloadStatus download={download} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
  const hasStatusMessages =
    hasUnsavedChanges || downloadLookup === 'loading' || downloadLookup === 'failed' || unconfiguredDownloads.length > 0

  const section = (
    <>
      <DataGridWorkspace
        sectionTitle={t('models.title')}
        notice={hasStatusMessages ? <div className='grid gap-3'>{statusMessages}</div> : undefined}
        actions={
          <Button
            type='button'
            variant='secondary'
            disabled={disabled || hasUnsavedChanges || loading}
            onClick={() => setAddOpen(true)}
          >
            <IconPlus className='size-4' /> {t('models.add')}
          </Button>
        }
        search={{
          value: searchDraft,
          applied: search,
          scope: 'models',
          placeholder: t('models.search'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        selection={{
          count: selectedIndexes.length,
          actions: (
            <>
              <Button
                type='button'
                variant='ghost'
                disabled={disabled}
                onClick={() => setSelectedEnabled(true)}
              >
                {t('models.enableSelected')}
              </Button>
              <Button
                type='button'
                variant='ghost'
                disabled={disabled}
                onClick={() => setSelectedEnabled(false)}
              >
                {t('models.disableSelected')}
              </Button>
              <Button
                type='button'
                variant='danger-ghost'
                disabled={disabled}
                onClick={removeSelected}
              >
                {t('models.removeSelected')}
              </Button>
            </>
          )
        }}
        disabled={loading}
      >
        <DataGrid
          columns={columns}
          data={visibleRows}
          virtualized={{ label: t('models.gridLabel'), resetKey: search }}
          focusRow={focusRow}
          getRowId={model => model.rowId}
          selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          minWidth='54rem'
          loading={loading ? { rowCount: 4 } : false}
          emptyState={
            <DataGridEmptyState
              artwork='models'
              title={t('models.emptyTitle')}
              description={t('models.emptyDescription')}
            />
          }
          rowContextMenu={row => (
            <>
              {selectedIds.has(row.original.rowId) && selectedIndexes.length > 1 ? (
                <>
                  <ContextMenuItem
                    disabled={disabled}
                    onSelect={() => setSelectedEnabled(true)}
                  >
                    {t('models.enableSelectedCount', { count: selectedIndexes.length })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={disabled}
                    onSelect={() => setSelectedEnabled(false)}
                  >
                    {t('models.disableSelectedCount', { count: selectedIndexes.length })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    variant='danger'
                    disabled={disabled}
                    onSelect={removeSelected}
                  >
                    <IconTrash className='size-4' />
                    {t('models.removeSelectedCount', { count: selectedIndexes.length })}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              <ContextMenuItem
                disabled={disabled}
                onSelect={() => setSettingsRowId(row.original.rowId)}
              >
                <IconSettings className='size-4' /> {t('models.edit')}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={disabled}
                onSelect={() => onUpdateModel(row.original.index, { enabled: !row.original.enabled })}
              >
                {row.original.enabled ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
                {row.original.enabled ? t('models.disableAction') : t('models.enableAction')}
              </ContextMenuItem>
              {initialProvider.kind === 'ollama' ? (
                <ContextMenuItem
                  disabled={
                    disabled ||
                    hasUnsavedChanges ||
                    isDownloadingModel ||
                    ['queued', 'running'].includes(modelDownloads[row.original.id]?.status)
                  }
                  onSelect={() => {
                    void onDownloadModel(row.original.id, row.original.label).catch(() => undefined)
                  }}
                >
                  <IconDownload className='size-4' />
                  {modelDownloads[row.original.id]?.status === 'failed'
                    ? t('models.retryDownload')
                    : t('models.download')}
                </ContextMenuItem>
              ) : null}
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={disabled}
                onSelect={() => onRemoveModel(row.original.index)}
              >
                <IconTrash className='size-4' /> {t('models.remove')}
              </ContextMenuItem>
            </>
          )}
        />
      </DataGridWorkspace>
      <ProviderModelSettingsDialog
        baseline={initialProvider.models.find(model => model.id === settingsRow?.id)}
        model={settingsRow}
        provider={initialProvider}
        onClose={() => setSettingsRowId(null)}
        onChange={onUpdateModel}
      />
      <ProviderModelAddDialog
        open={addOpen}
        isSubmitting={isDownloadingModel}
        isLoadingRemoteModels={isLoadingRemoteModels}
        providerKind={initialProvider.kind}
        configuredModelIds={modelRows.map(model => model.id)}
        remoteModels={remoteModels}
        remoteModelsError={remoteModelsError}
        onLoadRemoteModels={onLoadRemoteModels}
        onOpenChange={setAddOpen}
        onAddExisting={onAddModel}
        onDownload={onDownloadModel}
      />
    </>
  )

  return <EditorFormContext.Provider value={false}>{section}</EditorFormContext.Provider>
}

const editableModelSettings = (model?: AutomationAiProviderModel) =>
  model && {
    label: model.label.trim() || model.id,
    enabled: model.enabled,
    roles: model.roles,
    defaultFor: model.defaultFor,
    settings: model.settings ?? {}
  }
