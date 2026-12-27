'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Switch } from '@/components/ui/switch'
import { SettingsField } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { AiProvidersPageLayout } from './ai-providers-page-layout'
import { ProviderDialog } from './provider-dialog'
import { ProviderConnectionSection } from './provider-edit-form-sections'
import { ProviderEditorLayout } from './provider-editor-layout'
import {
  createProviderDraft,
  countProviderChanges,
  createProviderModelRows,
  emptyModel,
  emptyProvider,
  normalizeProviderForm,
  updateProviderModelAt
} from './provider-form-model'
import { ProviderHealthBanner } from './provider-health-badge'
import { ProviderModelDefaults } from './provider-model-defaults'
import { normalizeModelDefaults } from './provider-model-usage'
import { ProviderModelsGrid } from './provider-models-grid'
import { ProvidersGrid } from './providers-grid'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

const initialProvider: AutomationAiProvider = {
  ...emptyProvider(),
  id: 'local-models',
  label: 'Local model server',
  enabled: true,
  models: normalizeModelDefaults([
    { ...emptyModel(), id: 'device-controller:latest', label: 'Device controller', roles: ['controller', 'planner'] },
    { ...emptyModel(), id: 'screen-vision:latest', label: 'Screen vision', roles: ['vision'] }
  ])
}
const remoteModels = [
  { id: 'another-model:latest', label: 'Another model', parameterSize: '8B' },
  { id: 'device-controller:latest', label: 'Device controller' }
]
const noop = () => undefined

export const AiProvidersPreview = ({ view }: { view: 'list' | 'provider' }) => {
  const t = useTranslations('settingsOrchestrator')
  const [provider, setProvider] = useState(initialProvider)
  const [savedProvider, setSavedProvider] = useState(initialProvider)
  const dirty = JSON.stringify(normalizeProviderForm(provider)) !== JSON.stringify(normalizeProviderForm(savedProvider))
  const [creating, setCreating] = useState<AutomationAiProvider | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [suggestions, setSuggestions] = useState(true)
  const updateModels = (models: AutomationAiProvider['models']) =>
    setProvider(current => ({ ...current, models: normalizeModelDefaults(models) }))
  if (view === 'list')
    return (
      <>
        <AiProvidersPageLayout
          actions={<Button onClick={() => setCreating(createProviderDraft())}>{t('ai.addProvider')}</Button>}
          providers={
            <ProvidersGrid
              providers={[provider]}
              busyId={null}
              selectedIds={selected}
              onSelectedIdsChange={setSelected}
              onEnableSelected={noop}
              onDisableSelected={noop}
              onDeleteSelected={noop}
              onEdit={noop}
              onSetEnabled={noop}
              onDelete={noop}
            />
          }
          suggestions={
            <SettingsField
              controlId='preview-context'
              label={t('ai.suggestions.label')}
              description={t('ai.suggestions.description')}
            >
              <Switch
                checked={suggestions}
                onCheckedChange={setSuggestions}
              />
            </SettingsField>
          }
        />
        <ProviderDialog
          provider={creating}
          isSaving={false}
          onChange={setCreating}
          onClose={() => setCreating(null)}
          onSave={noop}
        />
      </>
    )
  return (
    <FieldChangesProvider
      value={normalizeProviderForm(provider)}
      baseline={normalizeProviderForm(savedProvider)}
    >
      <ProviderEditorLayout
        provider={provider}
        health={<ProviderHealthBanner provider={provider} />}
      >
        <ProviderConnectionSection
          provider={provider}
          onChange={patch => setProvider(current => ({ ...current, ...patch }))}
        />
        <ProviderModelDefaults
          models={provider.models}
          savedModels={savedProvider.models}
          onChange={(index, role) =>
            updateModels(
              provider.models.map((model, current) => ({
                ...model,
                defaultFor:
                  current === index ? [...model.defaultFor, role] : model.defaultFor.filter(item => item !== role)
              }))
            )
          }
        />
        <ProviderModelsGrid
          initialProvider={savedProvider}
          modelRows={createProviderModelRows(provider.models)}
          onAddModel={(id, label, roles) => {
            updateModels([
              ...provider.models,
              { ...emptyModel(), id, label: label || id, roles: roles ?? ['controller', 'planner'] }
            ])
            return true
          }}
          onBulkRemoveModels={indexes => updateModels(provider.models.filter((_, index) => !indexes.includes(index)))}
          onBulkUpdateModels={(indexes, patch) =>
            updateModels(
              provider.models.map((model, index) => (indexes.includes(index) ? { ...model, ...patch } : model))
            )
          }
          onDownloadModel={() => Promise.resolve()}
          onRemoveModel={index => updateModels(provider.models.filter((_, current) => current !== index))}
          onUpdateModel={(index, patch) => updateModels(updateProviderModelAt(provider.models, index, patch))}
          isDownloadingModel={false}
          isLoadingRemoteModels={false}
          modelDownloads={{}}
          remoteModels={remoteModels}
          remoteModelsError={null}
          onLoadRemoteModels={noop}
        />
        <UnsavedChangesBar
          changeCount={dirty ? Math.max(countProviderChanges(provider, savedProvider), 1) : 0}
          onSave={() => setSavedProvider(provider)}
          onDiscard={() => setProvider(savedProvider)}
        />
      </ProviderEditorLayout>
    </FieldChangesProvider>
  )
}
