import { beforeEach, expect, it, vi } from 'vitest'
import { GET } from './route'
import type { WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  features: vi.fn(),
  devices: vi.fn(),
  external: vi.fn(),
  apks: vi.fn(),
  workflows: vi.fn()
}))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: mocks.user }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: mocks.features }))
vi.mock('@/server/orchestrator/applications/application-gallery-query', () => ({
  listApplicationGallery: mocks.devices
}))
vi.mock('@/server/orchestrator/external-devices/operations', () => ({ loadExternalDeviceInventory: mocks.external }))
vi.mock('@/server/orchestrator/applications/apk-client', () => ({
  orchestratorApkUploadsClient: { listChoices: mocks.apks }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listOptions: mocks.workflows }
}))

beforeEach(() => {
  mocks.user.mockResolvedValue({ ownerUserId: 'operator', permissions: { 'applications:create': true } })
  mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: true }] })
  mocks.apks.mockResolvedValue([
    { id: 'file', displayName: 'Maps', packageName: 'app.maps', originalName: 'maps.apk', sha256: 'example' }
  ])
})
const request = (query: string) => GET(new Request('https://localhost/api/bff/search?' + query))

it('skips the local catalog and returns only authorized matches for refinement', async () => {
  const response = await request('q=app.&exclude=Devices&refine=1')
  const { data: result } = (await response.json()) as { data: WorkspaceSearchResponse }
  expect(mocks.user).toHaveBeenCalledWith('api')
  expect(mocks.apks).toHaveBeenCalledWith('operator')
  expect(mocks.devices).not.toHaveBeenCalled()
  expect(mocks.external).not.toHaveBeenCalled()
  expect(mocks.workflows).not.toHaveBeenCalled()
  expect(mocks.features).not.toHaveBeenCalled()
  expect(result.refinement?.map(item => item.title)).toEqual(['Maps'])
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
})

it('does not present a partial upstream response as a complete set for later queries', async () => {
  mocks.devices.mockRejectedValue(new Error('unavailable'))
  const response = await request('q=maps&refine=1')
  const { data: result } = (await response.json()) as { data: WorkspaceSearchResponse }
  expect(result.partial).toBe(true)
  expect(result.items).toHaveLength(1)
  expect(result.refinement).toBeUndefined()
})

it('leaves managed devices out while Android is off', async () => {
  mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: false }] })
  const response = await request('q=maps')
  const { data: result } = (await response.json()) as { data: WorkspaceSearchResponse }
  expect(mocks.devices).not.toHaveBeenCalled()
  expect(result.partial).toBe(false)
})
