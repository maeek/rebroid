import { expect, it } from 'vitest'
import { aiProviderInput, aiProviderModelInput, usageSetupInput } from './action-input'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

const model: AutomationAiProviderModel = {
  id: 'gpt-5.6-luna',
  label: 'GPT-5.6 Luna',
  roles: ['controller'],
  settings: { temperature: 0.2 },
  capabilities: { tools: true },
  enabled: true,
  defaultFor: []
}
const provider: AutomationAiProvider = {
  id: 'openai',
  label: 'OpenAI',
  kind: 'openai',
  protocol: 'openai-chat-completions',
  serverFlavor: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: null,
  models: [model],
  enabled: true
}

it('takes back a returned provider and drops its read-only fields', () => {
  const returned: AutomationAiProvider = {
    ...provider,
    billingIssue: { code: 'credit_balance_exhausted', observedAt: '2026-12-01T10:00:00.000Z' }
  }
  expect(aiProviderInput.parse(returned)).toEqual(provider)
  expect(aiProviderInput.partial().parse(returned)).toEqual(provider)
})

it('drops unknown fields of the models inside a provider', () => {
  const returned = {
    ...model,
    size: 1,
    settings: { ...model.settings, size: 1 },
    capabilities: { ...model.capabilities, size: true }
  }
  expect(aiProviderInput.parse({ ...provider, models: [returned] })).toEqual(provider)
})

it.each(['protocol', 'serverFlavor'] as const)('needs the %s of a whole provider only', field => {
  const { [field]: _omitted, ...rest } = provider
  expect(aiProviderInput.safeParse(rest).success).toBe(false)
  expect(aiProviderInput.partial().safeParse(rest).success).toBe(true)
})

it.each(['roles', 'defaultFor'] as const)('needs the %s of a model', field => {
  const { [field]: _omitted, ...rest } = model
  expect(aiProviderModelInput.safeParse(rest).success).toBe(false)
})

it('refuses a usage setup that names who completed it', () => {
  const setup = { revision: 3, selection: ['android' as const] }
  expect(usageSetupInput.parse(setup)).toEqual(setup)
  expect(usageSetupInput.safeParse({ ...setup, completedBy: 'Ada' }).success).toBe(false)
})
