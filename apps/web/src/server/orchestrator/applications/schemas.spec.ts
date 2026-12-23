import { describe, expect, it } from 'vitest'
import { applicationPreview } from '@/shared/testing/application-preview'
import { androidApplicationSchema, androidApplicationDetailRefreshSchema } from './schemas'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const managedApp = {
  kind: 'managed',
  operations: ['configure', 'start', 'stop', 'viewer', 'files'],
  id: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
  name: 'Pixel 9',
  ownerUserId: 'user-1',
  status: {
    currentStatus: 'running',
    lifecycleStage: 'ready',
    message: null,
    detail: null,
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
} satisfies OrchestratorApiSchemas['AndroidApplicationResponseDto']

describe('application response schemas', () => {
  it('accepts a managed device and keeps fields it does not check', () => {
    const parsed = androidApplicationSchema.parse(managedApp)

    expect(parsed).toEqual(managedApp)
    expect(parsed.runtime.resources.memoryLimitMb).toBe(4096)
  })

  it('accepts the shared application preview fixture', () => {
    expect(androidApplicationSchema.parse(applicationPreview)).toEqual(applicationPreview)
  })

  it('accepts a detail refresh with and without a device', () => {
    const state = { status: managedApp.status, errors: managedApp.errors, updatedAt: managedApp.updatedAt }

    expect(androidApplicationDetailRefreshSchema.parse({ ownerUserId: 'user-1', state, app: managedApp })).toEqual({
      ownerUserId: 'user-1',
      state,
      app: managedApp
    })
    expect(androidApplicationDetailRefreshSchema.parse({ ownerUserId: null, state: null, app: null }).app).toBeNull()
  })

  it.each([
    ['an unknown status', { ...managedApp, status: { ...managedApp.status, currentStatus: 'paused' } }],
    ['a missing id', { ...managedApp, id: undefined }],
    ['a nested section that is not an object', { ...managedApp, runtime: 'redroid' }],
    ['an error body', { statusCode: 500, message: 'Internal server error' }]
  ])('rejects a managed device with %s', (_, value) => {
    expect(androidApplicationSchema.safeParse(value).success).toBe(false)
  })
})
