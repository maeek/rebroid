import { aiProviderSchema } from '@rebroid/core/contracts/ai-providers'
import 'server-only'
import { z } from 'zod'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorSettingsClient } from './client'
import type { AiProviderBillingIssueEntry } from '@/shared/contracts/ai-provider'

const providerBillingSchema = z.array(aiProviderSchema.pick({ id: true, billingIssue: true }))

export const readAiProviderBillingIssues = async (signal?: AbortSignal): Promise<AiProviderBillingIssueEntry[]> => {
  await requireActingAdmin('api')
  const providers = providerBillingSchema.parse(await orchestratorSettingsClient.listAiProviders(signal))
  return providers.flatMap(({ id, billingIssue }) => (billingIssue ? [{ providerId: id, issue: billingIssue }] : []))
}
