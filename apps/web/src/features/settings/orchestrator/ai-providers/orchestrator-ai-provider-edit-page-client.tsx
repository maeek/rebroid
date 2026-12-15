'use client'

import { IconDeviceFloppy } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { MutationButton } from '@/components/ui/mutation-button'
import { DiscardChangesButton } from '@/shared/ui/actions/discard-changes-button'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { ProviderConnectionSection } from './provider-edit-form-sections'
import { ProviderEditorLayout, type ProviderEditorView } from './provider-editor-layout'
import { normalizeProviderForm } from './provider-form-model'
import { ProviderHealthBanner } from './provider-health-badge'
import { ProviderModelDefaults } from './provider-model-defaults'
import { ProviderModelsGrid } from './provider-models-grid'
import { useAiProviderBillingIssues } from './use-ai-provider-billing-issues'
import { useAiProviderEditController } from './use-ai-provider-edit-controller'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

const isProviderTabNavigation = (destination: URL, current: URL) =>
  destination.origin === current.origin &&
  destination.pathname === current.pathname &&
  [...destination.searchParams.keys()].every(key => key === 'view') &&
  [null, 'connection'].includes(destination.searchParams.get('view'))

export const OrchestratorAiProviderEditPageClient = ({
  initialProvider,
  containerId,
  view = 'models'
}: {
  initialProvider: AutomationAiProvider
  containerId?: string
  view?: ProviderEditorView
}) => {
  const t = useTranslations('settingsOrchestrator')
  const controller = useAiProviderEditController(initialProvider)
  const { provider, savedProvider, isDirty, isSaving, isDownloadingModel } = controller
  const { issues: billingIssues, resetIssues } = useAiProviderBillingIssues(
    view === 'connection' && savedProvider.kind === 'openai'
  )
  const billingIssue = billingIssues ? billingIssues.get(savedProvider.id) : savedProvider.billingIssue
  const busy = isSaving || isDownloadingModel
  const saveProvider = async () => {
    if (await controller.saveProvider()) resetIssues()
  }
  return (
    <FieldChangesProvider
      value={normalizeProviderForm(provider)}
      baseline={normalizeProviderForm(savedProvider)}
    >
      <ProviderEditorLayout
        provider={savedProvider}
        view={view}
        actions={
          <>
            {isDirty ? (
              <span
                className='self-center text-xs text-foreground-muted max-sm:sr-only'
                role='status'
              >
                {t('ai.editor.unsaved')}
              </span>
            ) : null}
            <DiscardChangesButton
              disabled={!isDirty || busy}
              onClick={controller.discardChanges}
            />
            <MutationButton
              type='button'
              pending={isSaving}
              pendingLabel={t('saving')}
              success={controller.saveSucceeded}
              disabled={!isDirty || isDownloadingModel}
              onClick={() => void saveProvider()}
            >
              <IconDeviceFloppy className='size-4' /> {t('save')}
            </MutationButton>
          </>
        }
        health={
          <ProviderHealthBanner
            provider={savedProvider}
            disabled={isDirty || busy}
          />
        }
      >
        {view === 'connection' ? (
          <ProviderConnectionSection
            provider={provider}
            billingIssue={billingIssue}
            containerId={provider.baseUrl === initialProvider.baseUrl ? containerId : undefined}
            disabled={busy}
            onChange={controller.updateProvider}
          />
        ) : (
          <>
            <ProviderModelDefaults
              models={provider.models}
              savedModels={savedProvider.models}
              disabled={busy}
              onChange={controller.setDefaultModel}
            />
            <ProviderModelsGrid
              initialProvider={savedProvider}
              modelRows={controller.modelRows}
              disabled={busy}
              hasUnsavedChanges={isDirty}
              onAddModel={controller.addModel}
              onBulkRemoveModels={controller.removeModels}
              onBulkUpdateModels={controller.updateModels}
              onDownloadModel={controller.downloadModel}
              onRemoveModel={controller.removeModel}
              onUpdateModel={controller.updateModel}
              isDownloadingModel={isDownloadingModel}
              isLoadingRemoteModels={controller.isLoadingRemoteModels}
              modelDownloads={controller.modelDownloads}
              downloadLookup={controller.downloadLookup}
              onRetryDownloadLookup={controller.retryDownloadLookup}
              remoteModels={controller.remoteModels}
              remoteModelsError={controller.remoteModelsError}
              onLoadRemoteModels={controller.loadRemoteModels}
            />
          </>
        )}
      </ProviderEditorLayout>
      <UnsavedChangesGuard
        dirty={isDirty}
        onDiscard={controller.discardChanges}
        preservesDraft={isProviderTabNavigation}
      />
    </FieldChangesProvider>
  )
}
