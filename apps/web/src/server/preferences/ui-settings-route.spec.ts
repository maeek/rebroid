import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/bff/preferences/ui-settings/route'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { getWebSettings } from '@/server/web-settings/store'
import {
  defaultOrchestratorUiSettings,
  defaultRuntimeSettingsResponse,
  defaultWebSettingsResponse
} from '@/shared/model/settings/orchestrator-ui-settings'
import { saveRuntimeUiSettings } from './ui-settings-service'

vi.mock('@/server/preferences/ui-settings-service', () => ({
  resetGeneralUiSettings: vi.fn(),
  resetRuntimeUiSettings: vi.fn(),
  saveAiUiSettings: vi.fn(),
  saveGeneralUiSettings: vi.fn(),
  saveRuntimeUiSettings: vi.fn()
}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'test-request' }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/config', () => ({ getOrchestratorBaseUrl: () => 'http://orchestrator:4100' }))
vi.mock('@/server/orchestrator/settings/client', () => ({
  orchestratorSettingsClient: { getSettings: vi.fn() }
}))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: vi.fn() }))

const request = (settings: unknown) =>
  new Request('https://localhost/api/bff/preferences/ui-settings', {
    method: 'POST',
    body: JSON.stringify({ operation: 'save-runtime', settings }),
    headers: { 'Content-Type': 'application/json' }
  })

beforeEach(() => vi.mocked(saveRuntimeUiSettings).mockResolvedValue(defaultOrchestratorUiSettings))

describe('Browser settings reads', () => {
  beforeEach(() => {
    vi.mocked(getWebSettings).mockResolvedValue({ ...defaultWebSettingsResponse, auditRetentionDays: 41 })
    vi.mocked(orchestratorSettingsClient.getSettings).mockResolvedValue({
      ...defaultRuntimeSettingsResponse,
      androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
      dockerImageRegistry: 'registry.internal',
      services: {
        ...defaultRuntimeSettingsResponse.services,
        ocr: { ...defaultRuntimeSettingsResponse.services.ocr, endpoint: 'http://ocr.internal' }
      }
    })
  })

  it('uses defaults for optional reads and propagates required read failures', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ isPlatformAdmin: false } as Awaited<
      ReturnType<typeof getCurrentUser>
    >)
    vi.mocked(orchestratorSettingsClient.getSettings).mockRejectedValue(new Error('offline'))
    await expect(getRequiredServerOrchestratorUiSettings()).rejects.toThrow('offline')
    const response = await GET()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      ok: true,
      data: { defaultContainerImage: defaultOrchestratorUiSettings.defaultContainerImage, orchestratorApiUrl: '' }
    })
  })

  it('returns a 401 for an expired API session before reading settings', async () => {
    vi.mocked(getCurrentUser).mockRejectedValueOnce(
      new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
    )
    const response = await GET()
    expect(getCurrentUser).toHaveBeenCalledExactlyOnceWith('api')
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({ ok: false, error: { code: 'unauthenticated' } })
    expect(getWebSettings).not.toHaveBeenCalled()
    expect(orchestratorSettingsClient.getSettings).not.toHaveBeenCalled()
  })
})

describe('Runtime settings BFF validation', () => {
  it('returns a validation error and request reference for malformed JSON', async () => {
    const response = await POST(new Request('https://example.test', { method: 'POST', body: '{' }))
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      requestId: 'test-request',
      error: { code: 'validation' }
    })
    expect(saveRuntimeUiSettings).not.toHaveBeenCalled()
  })
  it.each([
    { services: defaultOrchestratorUiSettings.services },
    { services: { ocr: defaultOrchestratorUiSettings.services.ocr } },
    { services: { firewall: defaultOrchestratorUiSettings.services.firewall } },
    { defaultContainerImage: 'local/runtime:latest' },
    { maxApkUploadSizeMb: 256, androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' } },
    { removeRuntimeOnStop: true },
    { removeDataOnDelete: false },
    { defaultInactivityTimeoutSeconds: -1 }
  ])('accepts a scoped update %o', async settings => {
    const response = await POST(request(settings))
    expect(response.status).toBe(200)
    expect(saveRuntimeUiSettings).toHaveBeenCalledExactlyOnceWith(settings)
  })
})
