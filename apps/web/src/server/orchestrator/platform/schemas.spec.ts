import { describe, expect, it } from 'vitest'
import { platformContainerDetailsSchema } from './schemas'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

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
  applicationId: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
  component: 'android-app',
  ports: [{ privatePort: 5555, publicPort: null, type: 'tcp', ip: null }],
  networks: ['rebroid-app-pixel-9']
} satisfies OrchestratorApiSchemas['DockerPlatformContainerDto']

describe('platform response schemas', () => {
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
})
