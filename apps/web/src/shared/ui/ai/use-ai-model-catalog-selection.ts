import { useCallback, useEffect, useEffectEvent, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import {
  selectCatalogProviderAndModel,
  selectMatchingVisionPair,
  selectRoleVisionCatalog,
  type AiModelRole
} from '@/shared/model/ai-model-catalog'
import type { AutomationAiModelCatalogProvider, AutomationAiProviderHealth } from '@/shared/contracts/ai-provider'

export type AiModelSelectionPatch = {
  providerId?: string
  modelId?: string
  visionProviderId?: string
  visionModelId?: string
}

type AiModelCatalogSelectionInput = {
  checkHealth?: (providerId: string, modelId: string, role: AiModelRole) => Promise<AutomationAiProviderHealth>
  loadCatalog: () => Promise<AutomationAiModelCatalogProvider[]>
  modelId: string
  onSelectionChange: (patch: AiModelSelectionPatch) => void
  providerId: string
  role: Exclude<AiModelRole, 'vision'>
  visionModelId: string
  visionProviderId: string
  selectionMode?: 'automatic' | 'explicit'
}

const errorHealth = ({
  error,
  fallback,
  modelId,
  providerId
}: {
  error: unknown
  fallback: string
  modelId: string
  providerId: string
}): AutomationAiProviderHealth => ({
  providerId,
  modelId,
  status: 'error',
  message: error instanceof Error ? error.message : fallback,
  checkedAt: new Date().toISOString()
})

const aiModelCatalogQueryKey = ['ai-model-catalog'] as const
const emptyCatalog: AutomationAiModelCatalogProvider[] = []
const catalogStaleTimeMs = 30_000
const healthStaleTimeMs = 60_000

export const useAiModelCatalogSelection = ({
  checkHealth,
  loadCatalog,
  modelId,
  onSelectionChange,
  providerId,
  role,
  visionModelId,
  selectionMode = 'automatic',
  visionProviderId
}: AiModelCatalogSelectionInput) => {
  const t = useTranslations('sharedUi.aiHealth')
  const catalogQuery = useQuery({
    queryKey: aiModelCatalogQueryKey,
    queryFn: () => loadCatalog(),
    staleTime: catalogStaleTimeMs
  })
  const catalog = catalogQuery.data ?? emptyCatalog
  const isLoadingCatalog = catalogQuery.isLoading

  const selection = useMemo(
    () =>
      selectRoleVisionCatalog({
        catalog,
        modelId,
        providerId,
        role,
        visionModelId,
        visionProviderId,
        preserveExplicitIds: selectionMode === 'explicit'
      }),
    [catalog, modelId, providerId, role, selectionMode, visionModelId, visionProviderId]
  )

  const patchSelectionFromCatalog = useEffectEvent((nextCatalog: AutomationAiModelCatalogProvider[]) => {
    const nextSelection = selectRoleVisionCatalog({
      role,
      catalog: nextCatalog,
      modelId,
      providerId,
      visionModelId,
      visionProviderId
    })
    const patch: AiModelSelectionPatch = {}
    if (nextSelection.selectedProvider && nextSelection.selectedProvider.id !== providerId) {
      patch.providerId = nextSelection.selectedProvider.id
    }
    if (nextSelection.selectedModel && nextSelection.selectedModel.id !== modelId) {
      patch.modelId = nextSelection.selectedModel.id
    }
    if (nextSelection.selectedVisionProvider && nextSelection.selectedVisionProvider.id !== visionProviderId) {
      patch.visionProviderId = nextSelection.selectedVisionProvider.id
    }
    if (nextSelection.selectedVisionModel && nextSelection.selectedVisionModel.id !== visionModelId) {
      patch.visionModelId = nextSelection.selectedVisionModel.id
    }
    if (Object.keys(patch).length > 0) onSelectionChange(patch)
  })

  const loadedCatalog = catalogQuery.data
  useEffect(() => {
    // Reports catalog defaults to the owner of the selection once a catalog arrives.
    if (loadedCatalog && selectionMode === 'automatic') patchSelectionFromCatalog(loadedCatalog)
  }, [loadedCatalog, selectionMode])

  const selectedProviderId = selection.selectedProvider?.id
  const selectedModelId = selection.selectedModel?.id
  const healthQuery = useQuery({
    queryKey: ['ai-model-health', role, selectedProviderId ?? null, selectedModelId ?? null],
    queryFn: async () => {
      if (!checkHealth || !selectedProviderId || !selectedModelId) return null
      try {
        return await checkHealth(selectedProviderId, selectedModelId, role)
      } catch (error) {
        return errorHealth({
          error,
          fallback: t('checkFailed'),
          providerId: selectedProviderId,
          modelId: selectedModelId
        })
      }
    },
    enabled: Boolean(checkHealth && selectedProviderId && selectedModelId),
    staleTime: healthStaleTimeMs,
    refetchOnWindowFocus: false,
    retry: false
  })
  const health = healthQuery.data ?? null
  const { refetch: refetchHealth } = healthQuery
  /** Says whether the model answered. */
  const recheckHealth = useCallback(async () => (await refetchHealth()).data?.status === 'ok', [refetchHealth])

  const selectPrimaryModel = useCallback(
    (nextProviderId: string, nextModelId = '') => {
      const { provider, model } = selectCatalogProviderAndModel(
        selection.primaryCatalog,
        nextProviderId,
        nextModelId,
        role
      )
      const patch: AiModelSelectionPatch = { providerId: nextProviderId, modelId: model?.id }
      if (selectionMode === 'automatic') {
        patch.modelId ??= ''
        const vision = selectMatchingVisionPair({
          plannerModel: model,
          plannerProvider: provider,
          visionCatalog: selection.visionCatalog
        })
        if (vision.model && vision.provider) {
          patch.visionProviderId = vision.provider.id
          patch.visionModelId = vision.model.id
        }
      }
      onSelectionChange(patch)
    },
    [onSelectionChange, role, selection.primaryCatalog, selection.visionCatalog, selectionMode]
  )

  const setVisionProviderId = useCallback(
    (nextProviderId: string) => {
      const nextSelection = selectCatalogProviderAndModel(selection.visionCatalog, nextProviderId, '', 'vision')
      onSelectionChange({
        visionProviderId: nextProviderId,
        visionModelId: nextSelection.model?.id
      })
    },
    [onSelectionChange, selection.visionCatalog]
  )

  return {
    ...selection,
    catalog,
    health: health?.providerId === selectedProviderId && health?.modelId === selectedModelId ? health : null,
    isCheckingHealth: healthQuery.isFetching,
    isLoadingCatalog,
    recheckHealth,
    selectPrimaryModel,
    setVisionModelId: (nextModelId: string) => onSelectionChange({ visionModelId: nextModelId }),
    setVisionProviderId
  }
}
