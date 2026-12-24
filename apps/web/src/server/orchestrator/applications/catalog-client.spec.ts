import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applicationPreview } from '@/shared/testing/application-preview'
import { orchestratorAppCatalogClient as client } from './catalog-client'
import type { AndroidDevice } from '@rebroid/core/contracts/android-devices'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const managedApp: AndroidDevice = {
  kind: 'managed',
  operations: ['configure', 'start', 'stop', 'viewer', 'files'],
  id: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
  name: 'Pixel 9',
  ownerUserId: 'user-1',
  status: {
    currentStatus: 'running',
    lifecycleStage: 'ready',
    message: null,
    detail: { code: 'ready', title: 'Ready', description: null, tone: 'success' },
    progress: null,
    recreateRequired: false,
    lastScrcpyActivityAt: '2026-01-01T00:05:00.000Z',
    lastStartedAt: '2026-01-01T00:00:00.000Z',
    lastStoppedAt: null,
    provisioningStartedAt: '2025-12-31T23:59:00.000Z',
    provisioningCompletedAt: '2026-01-01T00:00:00.000Z'
  },
  errors: { failure: null },
  runtime: {
    image: 'redroid/redroid:14.0.0-latest',
    kind: 'redroid',
    containerName: 'rebroid-app-pixel-9',
    containerId: 'a1b2c3',
    appliedRendering: { mode: 'software', renderDevice: null },
    containerArgs: null,
    adbPort: 5555,
    scrcpyTransport: 'webrtc',
    inactivityTimeoutSeconds: 900,
    resources: { memoryLimitMb: 4096, cpuLimitCpus: 2 }
  },
  storage: { volumeName: 'rebroid-data-pixel-9', profileMode: 'persistent', profileName: 'default', savedProfiles: [] },
  network: {
    networkName: 'rebroid-app-pixel-9',
    policy: { enabled: false, allowCidrs: [], allowInternet: false, result: null, appliedAt: null }
  },
  apk: { filePath: null, originalName: null, packageName: null, uploadedApkId: null },
  createdAt: '2025-12-31T23:59:00.000Z',
  updatedAt: '2026-01-01T00:05:00.000Z',
  detailRevision: '7'
}

const answer = (body: unknown) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)))

beforeEach(() => vi.stubEnv('ORCHESTRATOR_API_URL', 'http://orchestrator.test'))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('managed device answers', () => {
  it.each([
    ['a running device', managedApp],
    ['the shared preview fixture', { ...applicationPreview, id: managedApp.id }]
  ])('reads %s whole', async (_, app) => {
    answer(app)
    await expect(client.getApplication(app.id)).resolves.toEqual(app)
  })

  it('reads a detail refresh with and without a device', async () => {
    const state = { status: managedApp.status, errors: managedApp.errors, updatedAt: managedApp.updatedAt }
    const refresh = { ownerUserId: 'user-1', state, app: managedApp }
    answer(refresh)
    await expect(client.refreshApplicationDetail(managedApp.id)).resolves.toEqual(refresh)

    const unchanged = { ownerUserId: 'user-1', state: null, app: null }
    answer(unchanged)
    await expect(client.refreshApplicationDetail(managedApp.id, '7')).resolves.toEqual(unchanged)
  })

  it('reads a device in a status this version does not know', async () => {
    answer({ ...managedApp, status: { ...managedApp.status, currentStatus: 'paused' } })
    await expect(client.getApplication(managedApp.id)).resolves.toMatchObject({ status: { currentStatus: 'paused' } })
  })

  it.each([
    ['without an id', { ...managedApp, id: undefined }],
    [
      'whose runtime has no resource limits',
      { ...managedApp, runtime: { ...managedApp.runtime, resources: undefined } }
    ],
    ['whose ADB port is text', { ...managedApp, runtime: { ...managedApp.runtime, adbPort: '5555' } }],
    ['with an unnamed saved profile', { ...managedApp, storage: { ...managedApp.storage, savedProfiles: [{}] } }]
  ])('refuses a device %s', async (_, app) => {
    answer(app)
    await expect(client.getApplication(managedApp.id)).rejects.toMatchObject({ status: 502 })
  })
})
