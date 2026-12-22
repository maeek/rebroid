'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import {
  checkAutomationAiProviderCandidateHealthAction,
  createAutomationAiProviderAction,
  deleteAutomationAiProvidersAction,
  setAutomationAiProvidersEnabledAction
} from '@/server/orchestrator/settings/actions'
import { saveAiUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { SettingsField } from '@/shared/ui/settings/settings-layout'
import { AiProvidersPageLayout } from './ai-providers-page-layout'
import { ProviderDialog } from './provider-dialog'
import { createProviderDraft, normalizeProviderForm, type ProviderFormState } from './provider-form-model'
import { ProvidersGrid } from './providers-grid'
import { useAiProviderBillingIssues } from './use-ai-provider-billing-issues'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const OrchestratorAiProvidersPageClient = ({
  initialProviders,
  initialSettings
}: {
  initialProviders: AutomationAiProvider[]
  initialSettings: OrchestratorUiSettings
}) => {
  const failureText = useFailureText()
  const t = useTranslations('settingsOrchestrator.ai')
  const router = useRouter()
  const [providers, setProviders] = useState(initialProviders)
  const {
    selectedIds: selectedProviderIds,
    setSelectedIds: setSelectedProviderIds,
    deselect: deselectProviders
  } = useRowSelection(providers)
  const [settings, setSettings] = useState(initialSettings)
  const [editingProvider, setEditingProvider] = useState<ProviderFormState | null>(null)
  const [creationError, setCreationError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const suggestionsFeedback = useImmediateSave()
  const { isRefreshing, refresh } = useRouterRefresh()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingDeleteProviders, setPendingDeleteProviders] = useState<AutomationAiProvider[]>([])
  const { issues: billingIssues } = useAiProviderBillingIssues(providers.some(provider => provider.kind === 'openai'))

  useValueChange([initialProviders], () => setProviders(initialProviders))
  useValueChange([initialSettings], () => setSettings(initialSettings))

  const openCreateDialog = () => {
    setCreationError(null)
    setEditingProvider(
      createProviderDraft(
        'openai',
        providers.map(provider => provider.id)
      )
    )
  }

  const openEditDialog = (provider: AutomationAiProvider) => {
    router.push(pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: provider.id }))
  }

  const saveProvider = async () => {
    if (!editingProvider) return

    const input = normalizeProviderForm(editingProvider)
    if (!input.id || !input.baseUrl || (input.kind === 'openai' && !input.apiKey)) {
      setCreationError(t('create.incomplete'))
      return
    }

    setIsSaving(true)
    setCreationError(null)
    try {
      const health = await checkAutomationAiProviderCandidateHealthAction(input)
      if (health.status !== 'ok') {
        setCreationError(health.message)
        return
      }
      const saved = await createAutomationAiProviderAction(input)
      setProviders(current => {
        const withoutCurrent = current.filter(provider => provider.id !== saved.id)
        return [...withoutCurrent, saved].sort((left, right) => left.label.localeCompare(right.label))
      })
      setEditingProvider(null)
      toast({ title: t('create.created'), variant: 'success' })
      router.push(pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: saved.id }))
    } catch (error) {
      setCreationError(failureText.message(error))
    } finally {
      setIsSaving(false)
    }
  }

  // The actions refresh the page themselves. A failed request may have changed providers without saying so.
  const refreshUnlessAll = (succeededIds: ReadonlySet<string>, targets: AutomationAiProvider[]) => {
    if (succeededIds.size < targets.length) refresh()
  }

  const updateSelectedProviders = async (enabled: boolean) => {
    const selected = providers.filter(provider => selectedProviderIds.has(provider.id))
    if (selected.length === 0) return

    setBusyId('bulk')
    try {
      const { values, succeededIds } = await runBulkAction(
        failureText,
        selected,
        items =>
          setAutomationAiProvidersEnabledAction(
            items.map(provider => provider.id),
            enabled
          ),
        {
          successTitle: enabled ? t('bulk.enabled') : t('bulk.disabled'),
          failureTitle: t('bulk.updateFailed')
        }
      )
      setProviders(current => current.map(provider => values.get(provider.id) ?? provider))
      deselectProviders(succeededIds)
      refreshUnlessAll(succeededIds, selected)
    } finally {
      setBusyId(null)
    }
  }

  const confirmDeleteProviders = async () => {
    if (pendingDeleteProviders.length === 0) return
    setBusyId(pendingDeleteProviders.length === 1 ? pendingDeleteProviders[0].id : 'bulk')
    try {
      const single = pendingDeleteProviders.length === 1
      const { succeededIds: deletedIds } = await runBulkAction(
        failureText,
        pendingDeleteProviders,
        items => deleteAutomationAiProvidersAction(items.map(provider => provider.id)),
        {
          successTitle: single ? t('bulk.deletedOne') : t('bulk.deletedMany'),
          failureTitle: single ? t('bulk.deleteFailedOne') : t('bulk.deleteFailedMany')
        }
      )
      setProviders(current => current.filter(provider => !deletedIds.has(provider.id)))
      deselectProviders(deletedIds)
      if (!single || deletedIds.size) setPendingDeleteProviders([])
      refreshUnlessAll(deletedIds, pendingDeleteProviders)
    } finally {
      setBusyId(null)
    }
  }

  const updateContextualSuggestions = async (aiContextualSuggestionsEnabled: boolean) => {
    try {
      await suggestionsFeedback.save('suggestions', async () => {
        const saved = await saveAiUiSettings({
          aiContextualSuggestionsEnabled
        })
        setSettings(saved)
      })
    } catch (error) {
      toast({
        title: t('suggestions.saveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    }
  }

  return (
    <>
      <AiProvidersPageLayout
        breadcrumbRefresh={
          <PlatformPageRefreshButton
            refreshResult={{ version: initialProviders, succeeded: true }}
            isRefreshing={isRefreshing}
            onRefresh={refresh}
          />
        }
        actions={
          <Button
            type='button'
            onClick={openCreateDialog}
          >
            <IconPlus className='size-4' />
            {t('addProvider')}
          </Button>
        }
        providers={
          <ProvidersGrid
            providers={providers}
            billingIssues={billingIssues}
            busyId={busyId}
            selectedIds={selectedProviderIds}
            onSelectedIdsChange={setSelectedProviderIds}
            onEnableSelected={() => void updateSelectedProviders(true)}
            onDisableSelected={() => void updateSelectedProviders(false)}
            onDeleteSelected={() =>
              setPendingDeleteProviders(providers.filter(provider => selectedProviderIds.has(provider.id)))
            }
            onEdit={openEditDialog}
            onDelete={provider => setPendingDeleteProviders([provider])}
          />
        }
        suggestions={
          <SettingsField
            controlId='ai-context-suggestions'
            label={t('suggestions.label')}
            description={t('suggestions.description')}
          >
            <MutationSwitch
              checked={settings.aiContextualSuggestionsEnabled}
              pending={suggestionsFeedback.pendingId !== null}
              success={suggestionsFeedback.savedId === 'suggestions'}
              onCheckedChange={value => void updateContextualSuggestions(value)}
            />
          </SettingsField>
        }
      />

      <ProviderDialog
        provider={editingProvider}
        existingIds={providers.map(provider => provider.id)}
        error={creationError}
        isSaving={isSaving}
        onChange={provider => {
          setEditingProvider(provider)
          setCreationError(null)
        }}
        onClose={() => setEditingProvider(null)}
        onSave={() => void saveProvider()}
      />
      <ConfirmMutationDialog
        open={pendingDeleteProviders.length > 0}
        title={
          pendingDeleteProviders.length === 1
            ? t('deleteConfirm.titleOne', { name: pendingDeleteProviders[0]?.label ?? '' })
            : t('deleteConfirm.titleMany', { count: pendingDeleteProviders.length })
        }
        description={t('deleteConfirm.description')}
        confirmLabel={
          pendingDeleteProviders.length === 1 ? t('deleteConfirm.confirmOne') : t('deleteConfirm.confirmMany')
        }
        pendingLabel={t('deleteConfirm.pending')}
        pending={busyId !== null}
        onOpenChange={open => {
          if (!open) setPendingDeleteProviders([])
        }}
        onConfirm={() => void confirmDeleteProviders()}
      />
    </>
  )
}
