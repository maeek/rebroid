import { unwrapActionResult } from '@/shared/actions/action-result'
import type { AiModelRole } from '@/shared/model/ai-model-catalog'

// Loaded with the first read: most pages that can pick a model are opened without doing so.
const actions = () => import('@/server/orchestrator/settings/actions')

/** The providers and models this account may choose from. It throws what the server answered. */
export const readAiModelCatalog = async () =>
  unwrapActionResult(await (await actions()).listAutomationAiModelCatalogAction())

/** Asks the provider whether it is there and has the model. */
export const checkAiModelHealth = async (providerId: string, modelId?: string, role?: AiModelRole) =>
  unwrapActionResult(await (await actions()).checkAutomationAiProviderHealthAction({ providerId, modelId, role }))
