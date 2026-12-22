import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { applicationPreview } from '@/shared/testing/application-preview'
import { androidApplicationSchema, androidApplicationDetailRefreshSchema } from './applications/schemas'
import { automationRunEventPageSchema, automationRunSchema } from './automations/schemas'
import { platformContainerDetailsSchema } from './platform/schemas'
import { contractObject } from './response-schema'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'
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

// Matches the run fixture used by the AI agent chat session spec.
const run = {
  id: 'run_1',
  automationId: 'automation_1',
  automationTriggerId: null,
  ownerUserId: 'user_1',
  targetDeviceId: 'app_1',
  targetKind: 'managed',
  targetProfileMode: 'temporary',
  targetProfileName: null,
  trigger: 'manual',
  status: 'success',
  startedAt: null,
  completedAt: null,
  stepResults: [],
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
} satisfies AutomationRun

const userEvent = {
  id: 'event_1',
  runId: 'run_1',
  ownerUserId: 'user_1',
  sequence: 1,
  type: 'ai.user.message',
  stepId: null,
  parentStepId: null,
  message: 'Find Downloads',
  data: { clientMessageId: 'turn_1' },
  createdAt: '2026-01-01T00:00:00.000Z'
} satisfies AutomationRunEvent

const container = {
  id: 'a1b2c3d4e5f6',
  shortId: 'a1b2c3d4e5f6',
  names: ['rebroid-app-pixel-9'],
  image: 'redroid/redroid:14.0.0-latest',
  imageId: 'sha256:abc',
  command: '/init qemu=1',
  createdAt: '2026-01-01T00:00:00.000Z',
  state: 'running',
  status: 'Up 5 minutes',
  labels: { 'rebroid.managed': 'true' },
  managed: true,
  orphaned: false,
  applicationId: managedApp.id,
  component: 'android-app',
  ports: [{ privatePort: 5555, publicPort: null, type: 'tcp', ip: null }],
  networks: ['rebroid-app-pixel-9']
} satisfies OrchestratorApiSchemas['DockerPlatformContainerDto']

describe('orchestrator response schemas', () => {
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

  it('accepts workflow runs and event pages', () => {
    expect(automationRunSchema.parse(run)).toEqual(run)
    expect(automationRunEventPageSchema.parse({ events: [userEvent], nextAfter: null })).toEqual({
      events: [userEvent],
      nextAfter: null
    })
    expect(automationRunSchema.safeParse({ ...run, stepResults: null }).success).toBe(false)
  })

  it('accepts container details with related resources', () => {
    const details = {
      container: { ...container, applicationName: 'Pixel 9' },
      inspect: { Id: container.id, State: { Running: true } },
      relatedImage: null,
      relatedNetworks: []
    }

    expect(platformContainerDetailsSchema.parse(details)).toEqual(details)
    expect(platformContainerDetailsSchema.safeParse({ ...details, relatedNetworks: {} }).success).toBe(false)
  })

  it('fails to compile when a schema drifts from its contract type', () => {
    type Contract = { id: string; count: number | null }

    const valid = contractObject<Contract>()({ id: z.string(), count: z.number().nullable() })
    // @ts-expect-error The shape omits the contract's `count` key.
    contractObject<Contract>()({ id: z.string() })
    // @ts-expect-error The shape does not accept the contract's null `count`.
    contractObject<Contract>()({ id: z.string(), count: z.number() })

    expect(valid.parse({ id: 'a', count: null, extra: true })).toEqual({ id: 'a', count: null, extra: true })
  })
})
