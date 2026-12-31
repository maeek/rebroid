import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import {
  createAutomationAiProviderModelAction,
  downloadAutomationAiProviderModelAction,
  getAutomationAiProviderModelDownloadAction,
  listAutomationAiProviderRemoteModelsAction,
  updateAutomationAiProviderAction
} from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isModelDownloadActive } from '@/shared/model/ai-model-download'
import { pagePath } from '@/shared/navigation/path'
import {
  createProviderModelRows,
  emptyModel,
  normalizeProviderForm,
  setDefaultProviderModelAt,
  updateProviderModelAt,
  type AutomationAiProviderModelRole,
  type ProviderFormState
} from './provider-form-model'
import { normalizeModelDefaults, normalizeModelRoles } from './provider-model-usage'
import type {
  AutomationAiProvider,
  AutomationAiProviderModel,
  AutomationAiProviderModelDownload,
  AutomationAiProviderRemoteModel
} from '@/shared/contracts/ai-provider'

const appendDownloadedModel = (current: ProviderFormState, modelId: string, label?: string): ProviderFormState =>
  current.models.some(model => model.id === modelId)
    ? current
    : {
        ...current,
        models: normalizeModelDefaults([...current.models, { ...emptyModel(), id: modelId, label: label || modelId }])
      }

const downloadProgressIntervalMs = 1500

const downloadLookupState = (
  enabled: boolean,
  status: 'pending' | 'error' | 'success'
): 'loading' | 'failed' | 'ready' => {
  if (!enabled || status === 'success') return 'ready'
  return status === 'error' ? 'failed' : 'loading'
}

const controllerPlannerRoles = (): AutomationAiProviderModelRole[] => ['controller', 'planner']

export const useAiProviderEditController = (initialProvider: AutomationAiProvider) => {
  const router = useRouter()
  const t = useTranslations('settingsOrchestrator.ai.toasts')
  const failureText = useFailureText()
  const [provider, setProvider] = useState<ProviderFormState>(() => structuredClone(initialProvider))
  const [savedProvider, setSavedProvider] = useState(initialProvider)
  const saveFeedback = useSaveFeedback(JSON.stringify(provider))
  const isDirty =
    JSON.stringify(normalizeProviderForm(provider)) !== JSON.stringify(normalizeProviderForm(savedProvider))
  const mutationInFlight = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDownloadingModel, setIsDownloadingModel] = useState(false)
  const [trackedDownloads, setTrackedDownloads] = useState<Record<string, AutomationAiProviderModelDownload>>({})
  const [remoteModels, setRemoteModels] = useState<AutomationAiProviderRemoteModel[]>([])
  const [isLoadingRemoteModels, setIsLoadingRemoteModels] = useState(false)
  const [remoteModelsError, setRemoteModelsError] = useState<string | null>(null)
  const modelRows = useMemo(() => createProviderModelRows(provider.models), [provider.models])

  const updateProvider = (patch: Partial<ProviderFormState>) => setProvider(current => ({ ...current, ...patch }))

  const updateModel = useCallback((index: number, patch: Partial<AutomationAiProviderModel>) => {
    setProvider(current => ({
      ...current,
      models: normalizeModelDefaults(updateProviderModelAt(current.models, index, patch))
    }))
  }, [])

  const removeModel = useCallback(
    (index: number) =>
      setProvider(current => ({
        ...current,
        models: normalizeModelDefaults(current.models.filter((_, modelIndex) => modelIndex !== index))
      })),
    []
  )

  const updateModels = useCallback((indexes: number[], patch: Partial<AutomationAiProviderModel>) => {
    const selectedIndexes = new Set(indexes)
    setProvider(current => ({
      ...current,
      models: normalizeModelDefaults(
        current.models.map((model, modelIndex) => (selectedIndexes.has(modelIndex) ? { ...model, ...patch } : model))
      )
    }))
  }, [])

  const removeModels = useCallback((indexes: number[]) => {
    const selectedIndexes = new Set(indexes)
    setProvider(current => ({
      ...current,
      models: normalizeModelDefaults(current.models.filter((_, modelIndex) => !selectedIndexes.has(modelIndex)))
    }))
  }, [])

  const setDefaultModel = useCallback(
    (index: number, role: AutomationAiProviderModelRole) =>
      setProvider(current => ({
        ...current,
        models: setDefaultProviderModelAt(current.models, index, role)
      })),
    []
  )

  const addModel = useCallback(
    async (modelId: string, label?: string, roles: AutomationAiProviderModelRole[] = controllerPlannerRoles()) => {
      if (isDirty || mutationInFlight.current) return false
      const normalizedModelId = modelId.trim()
      if (!normalizedModelId) {
        toast({
          title: t('modelIdRequired'),
          description: t('selectModel'),
          variant: 'danger'
        })
        return false
      }

      if (provider.models.some(model => model.id === normalizedModelId)) {
        toast({
          title: t('modelExists'),
          description: normalizedModelId,
          variant: 'danger'
        })
        return false
      }

      const nextLabel = label?.trim() || normalizedModelId
      const nextModel = {
        ...emptyModel(),
        id: normalizedModelId,
        label: nextLabel,
        roles: normalizeModelRoles(roles),
        defaultFor: provider.models.length === 0 ? normalizeModelRoles(roles) : []
      }

      mutationInFlight.current = true
      try {
        const savedModel = unwrapActionResult(
          await createAutomationAiProviderModelAction({ providerId: initialProvider.id, model: nextModel })
        )
        setProvider(current => ({
          ...current,
          models: normalizeModelDefaults([...current.models, savedModel])
        }))
        setSavedProvider(current => ({ ...current, models: normalizeModelDefaults([...current.models, savedModel]) }))
        toast({ title: t('modelAdded'), description: normalizedModelId, variant: 'success' })
        router.refresh()
        return true
      } catch (error) {
        toast({ title: t('addFailed'), ...failureText.toastFields(error), variant: 'danger' })
        return false
      } finally {
        mutationInFlight.current = false
      }
    },
    [failureText, initialProvider.id, isDirty, provider.models, router, t]
  )

  const downloadsQuery = useQuery({
    queryKey: ['ai-provider-model-downloads', initialProvider.id],
    queryFn: ({ signal }) =>
      getBff<AutomationAiProviderModelDownload[]>(
        `/api/bff/platform/ai-providers/${encodeURIComponent(initialProvider.id)}/model-downloads`,
        signal
      ),
    enabled: initialProvider.kind === 'ollama',
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    retry: false
  })
  const restoredDownloads = downloadsQuery.data
  const modelDownloads = useMemo(
    () => ({
      ...Object.fromEntries((restoredDownloads ?? []).map(job => [job.modelId, job])),
      ...trackedDownloads
    }),
    [restoredDownloads, trackedDownloads]
  )
  const downloadLookup = downloadLookupState(initialProvider.kind === 'ollama', downloadsQuery.status)

  const hasActiveDownloads = Object.values(modelDownloads).some(isModelDownloadActive)
  useVisibilityAwareInterval({
    enabled: hasActiveDownloads,
    intervalMs: downloadProgressIntervalMs,
    runOnFocus: false,
    task: async signal => {
      const active = Object.values(modelDownloads).filter(isModelDownloadActive)
      const results = await Promise.all(
        active.map(async download => {
          try {
            return unwrapActionResult(
              await getAutomationAiProviderModelDownloadAction({
                providerId: initialProvider.id,
                downloadId: download.id
              })
            )
          } catch {
            return null
          }
        })
      )
      if (signal.aborted) return
      const updates = results.filter((download): download is AutomationAiProviderModelDownload => download !== null)
      if (updates.length === 0) return
      setTrackedDownloads(current => ({
        ...current,
        ...Object.fromEntries(
          updates
            .filter(download => (current[download.modelId] ?? modelDownloads[download.modelId])?.id === download.id)
            .map(download => [download.modelId, download])
        )
      }))
      for (const next of updates) {
        if (modelDownloads[next.modelId]?.id !== next.id) continue
        if (next.status === 'completed') {
          setProvider(current => appendDownloadedModel(current, next.modelId, next.label))
          setSavedProvider(current => appendDownloadedModel(current, next.modelId, next.label))
          toast({ title: t('modelDownloaded'), description: next.modelId, variant: 'success' })
          router.refresh()
        }
        if (next.status === 'failed')
          toast({ title: t('downloadFailed'), description: next.message, variant: 'danger' })
      }
    }
  })

  const loadRemoteModels = useCallback(async () => {
    setIsLoadingRemoteModels(true)
    setRemoteModelsError(null)
    try {
      setRemoteModels(unwrapActionResult(await listAutomationAiProviderRemoteModelsAction(initialProvider.id)))
    } catch (error) {
      setRemoteModels([])
      setRemoteModelsError(failureText.message(error, t('listFailed')))
    } finally {
      setIsLoadingRemoteModels(false)
    }
  }, [failureText, initialProvider.id, t])

  const downloadModel = async (modelId: string, label?: string) => {
    if (isDirty || mutationInFlight.current) throw new Error(t('saveFirst'))
    const normalizedModelId = modelId.trim()
    if (!normalizedModelId) {
      toast({
        title: t('modelIdRequired'),
        description: t('enterOllamaModel'),
        variant: 'danger'
      })
      return
    }

    mutationInFlight.current = true
    setIsDownloadingModel(true)
    try {
      const job = unwrapActionResult(
        await downloadAutomationAiProviderModelAction({
          providerId: initialProvider.id,
          modelId: normalizedModelId,
          label: label?.trim() || undefined
        })
      )
      setTrackedDownloads(current => ({ ...current, [job.modelId]: job }))
      toast({ title: t('downloadStarted'), description: normalizedModelId, variant: 'success' })
    } catch (error) {
      toast({ title: t('downloadFailed'), ...failureText.toastFields(error), variant: 'danger' })
      throw error
    } finally {
      mutationInFlight.current = false
      setIsDownloadingModel(false)
    }
  }

  const saveProvider = async () => {
    if (mutationInFlight.current) return
    const input = normalizeProviderForm(provider)
    if (!input.id || !input.baseUrl) {
      toast({
        title: t('incomplete'),
        description: t('incompleteDescription'),
        variant: 'danger'
      })
      return
    }

    mutationInFlight.current = true
    saveFeedback.resetSaveFeedback()
    setIsSaving(true)
    try {
      const saved = unwrapActionResult(
        await updateAutomationAiProviderAction({ providerId: initialProvider.id, input })
      )
      const nextProvider = structuredClone(saved)
      setProvider(nextProvider)
      saveFeedback.confirmSaved(JSON.stringify(nextProvider))
      setSavedProvider(saved)
      if (saved.id !== initialProvider.id) {
        afterClosingBackEntry(() =>
          router.replace(pagePath('/admin/integrations/ai-providers/[providerId]', { providerId: saved.id }))
        )
      } else {
        router.refresh()
      }
      return saved
    } catch (error) {
      toast({ title: t('saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      mutationInFlight.current = false
      setIsSaving(false)
    }
  }

  return {
    addModel,
    downloadModel,
    isDownloadingModel,
    isLoadingRemoteModels,
    isSaving,
    isDirty,
    savedProvider,
    discardChanges: () => setProvider(structuredClone(savedProvider)),
    loadRemoteModels,
    modelDownloads,
    downloadLookup,
    retryDownloadLookup: () => void downloadsQuery.refetch(),
    modelRows,
    provider,
    removeModel,
    removeModels,
    remoteModels,
    remoteModelsError,
    saveProvider,
    saveSucceeded: saveFeedback.saved,
    setDefaultModel,
    updateModel,
    updateModels,
    updateProvider
  }
}
