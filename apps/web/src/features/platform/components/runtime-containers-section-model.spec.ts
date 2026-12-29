import { describe, expect, it } from 'vitest'
import {
  canRestartInBulkAction,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds,
  shouldStopContainerInBulkAction
} from './runtime-containers-section-model'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

const container = (overrides: Partial<OnDockerHost<PlatformContainer>> = {}): OnDockerHost<PlatformContainer> =>
  ({
    hostId: 'local',
    hostName: 'Rebroid host',
    id: 'container-1',
    shortId: 'abc123',
    names: ['rebroid-app'],
    image: 'redroid',
    imageId: 'image-1',
    state: 'running',
    status: 'Up',
    createdAt: '2026-01-01T00:00:00.000Z',
    managed: true,
    orphaned: false,
    applicationId: 'app-1',
    ports: [],
    networks: [],
    ...overrides
  }) as OnDockerHost<PlatformContainer>

describe('orchestrator containers section model', () => {
  it('stops only running containers during stop bulk actions', () => {
    expect(shouldStopContainerInBulkAction(container({ state: 'running' }))).toBe(true)
    expect(shouldStopContainerInBulkAction(container({ state: 'exited' }))).toBe(false)
  })

  it('restarts neither devices nor Rebroid’s own services in a selection', () => {
    const web = { managed: false, applicationId: null }
    expect(canRestartInBulkAction(container(web))).toBe(true)
    expect(canRestartInBulkAction(container())).toBe(false)
    expect(canRestartInBulkAction(container({ ...web, ownService: true }))).toBe(false)
  })

  it('starts only stopped platform containers, leaving device runtimes to their device', () => {
    expect(canStartPlatformContainer(container({ state: 'exited', applicationId: null }))).toBe(true)
    expect(canStartPlatformContainer(container({ state: 'created', applicationId: null }))).toBe(true)
    expect(canStartPlatformContainer(container({ state: 'running', applicationId: null }))).toBe(false)
    expect(canStartPlatformContainer(container({ state: 'dead', applicationId: null }))).toBe(false)
    expect(canStartPlatformContainer(container({ state: 'exited', applicationId: 'app-1' }))).toBe(false)
  })

  it('adds visible orphaned containers to the current selection', () => {
    const selectedIds = selectVisibleOrphanedContainerIds(
      [
        container({ id: 'a', orphaned: true }),
        container({ id: 'b', orphaned: false }),
        container({ hostId: 'host-2', id: 'a', orphaned: false })
      ],
      new Set(['local/existing'])
    )

    expect([...selectedIds]).toEqual(['local/existing', 'local/a'])
  })
})
