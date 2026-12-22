import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadFeatureFlags, requireFeature } from '../features'
import { emptyRequest, jsonRequest } from '../request'
import { orchestratorSettingsClient } from './client'
import { clearFeatureManifest } from './feature-manifest-cache'

vi.mock('next/server', () => ({ connection: vi.fn() }))
vi.mock('../request', () => ({ emptyRequest: vi.fn(), jsonRequest: vi.fn(), requestVoid: vi.fn() }))

const manifest = (revision: number) => ({ revision, features: [] })

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  clearFeatureManifest()
})
afterEach(() => vi.useRealTimers())

it('asks the orchestrator once for requests at the same time and shortly after', async () => {
  vi.mocked(emptyRequest).mockResolvedValue(manifest(1))
  await Promise.all([loadFeatureFlags(), loadFeatureFlags()])
  vi.advanceTimersByTime(1_000)
  expect(await loadFeatureFlags()).toEqual(manifest(1))
  expect(emptyRequest).toHaveBeenCalledTimes(1)
})

it('reads again within two seconds', async () => {
  vi.mocked(emptyRequest).mockResolvedValueOnce(manifest(1)).mockResolvedValueOnce(manifest(2))
  await loadFeatureFlags()
  vi.advanceTimersByTime(2_000)
  expect(await loadFeatureFlags()).toEqual(manifest(2))
})

it('does not keep a failure', async () => {
  vi.mocked(emptyRequest).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(manifest(1))
  expect(await loadFeatureFlags()).toBeNull()
  expect(await loadFeatureFlags()).toEqual(manifest(1))
})

it.each([
  ['a save', () => orchestratorSettingsClient.updateFeatures({ revision: 1, changes: [] })],
  [
    'the usage setup',
    () =>
      orchestratorSettingsClient.applyUsageSetup({} as Parameters<typeof orchestratorSettingsClient.applyUsageSetup>[0])
  ],
  [
    'a failed save, which may still have landed',
    () => orchestratorSettingsClient.updateFeatures({ revision: 0, changes: [] })
  ]
])('reads again right after %s', async (name, change) => {
  vi.mocked(emptyRequest).mockResolvedValueOnce(manifest(1)).mockResolvedValueOnce(manifest(2))
  if (name.startsWith('a failed')) vi.mocked(jsonRequest).mockRejectedValue(new Error('timeout'))
  else vi.mocked(jsonRequest).mockResolvedValue(manifest(2))
  await loadFeatureFlags()
  await change().catch(() => undefined)
  expect(await loadFeatureFlags()).toEqual(manifest(2))
})

it('drops an older read that ends after a save', async () => {
  const slow = Promise.withResolvers<ReturnType<typeof manifest>>()
  vi.mocked(emptyRequest).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(manifest(2))
  vi.mocked(jsonRequest).mockResolvedValue(manifest(2))
  const older = loadFeatureFlags()
  await orchestratorSettingsClient.updateFeatures({ revision: 1, changes: [] })
  expect(await loadFeatureFlags()).toEqual(manifest(2))
  slow.resolve(manifest(1))
  expect(await older).toEqual(manifest(1))
  expect(await loadFeatureFlags()).toEqual(manifest(2))
  expect(emptyRequest).toHaveBeenCalledTimes(2)
})

it('still refuses a disabled feature as unavailable', async () => {
  vi.mocked(emptyRequest).mockResolvedValue(manifest(1))
  await expect(requireFeature('feature.workflows', 'api')).rejects.toMatchObject({
    status: 404,
    message: 'Feature unavailable.'
  })
})
