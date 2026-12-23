import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { logger } from '@/server/observability/logger'
import { defaultRuntimeSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import { orchestratorSettingsClient as client } from './client'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const provider: AutomationAiProvider = {
  id: 'openai',
  label: 'OpenAI',
  kind: 'openai',
  protocol: 'openai-chat-completions',
  serverFlavor: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'masked-key',
  models: [],
  enabled: true,
  billingIssue: { code: 'credit_balance_exhausted', observedAt: '2026-12-01T10:00:00.000Z' }
}
const invalid = 'The orchestrator returned an invalid response.'
const fetchMock = vi.fn()
const answer = (body: unknown) => fetchMock.mockImplementation(() => Promise.resolve(Response.json(body)))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

it('reads the settings with their services', async () => {
  answer(defaultRuntimeSettingsResponse)
  await expect(client.getSettings()).resolves.toEqual(defaultRuntimeSettingsResponse)
})

it('refuses settings with a wrong value inside a service', async () => {
  const { services } = defaultRuntimeSettingsResponse
  answer({
    ...defaultRuntimeSettingsResponse,
    services: { ...services, ocr: { ...services.ocr, timeoutMs: '15000' } }
  })
  await expect(client.getSettings()).rejects.toThrow(invalid)
  expect(logger.error).toHaveBeenCalledWith(
    'orchestrator.invalid_response',
    expect.objectContaining({ issues: ['services.ocr.timeoutMs: invalid_type'] })
  )
})

it('reads a provider with its billing issue', async () => {
  answer([provider])
  await expect(client.listAiProviders()).resolves.toEqual([provider])
})

it('refuses a malformed provider without repeating its key', async () => {
  answer([{ ...provider, enabled: 'yes' }])
  const error: unknown = await client.listAiProviders().catch((reason: unknown) => reason)
  expect(error).toMatchObject({ message: invalid })
  expect(JSON.stringify([error, vi.mocked(logger.error).mock.calls])).not.toContain('masked-key')
})
