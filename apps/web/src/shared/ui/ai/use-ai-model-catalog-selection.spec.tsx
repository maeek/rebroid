import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { useAiModelCatalogSelection } from './use-ai-model-catalog-selection'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'

const catalog = [
  {
    id: 'local',
    label: 'Local',
    kind: 'ollama',
    models: [
      {
        id: 'qwen',
        label: 'Qwen',
        roles: ['planner', 'vision'],
        defaultFor: ['planner', 'vision'],
        enabled: true,
        settings: {}
      }
    ]
  }
] satisfies AutomationAiModelCatalogProvider[]

describe('useAiModelCatalogSelection', () => {
  it('patches missing planner and vision selection from the catalog', async () => {
    const onSelectionChange = vi.fn()
    renderHook(
      () =>
        useAiModelCatalogSelection({
          role: 'planner',
          loadCatalog: () => Promise.resolve(catalog),
          modelId: '',
          onSelectionChange,
          providerId: '',
          visionModelId: '',
          visionProviderId: ''
        }),
      { wrapper: QueryClientWrapper }
    )

    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenCalledWith({
        providerId: 'local',
        modelId: 'qwen',
        visionProviderId: 'local',
        visionModelId: 'qwen'
      })
    )
  })
})
