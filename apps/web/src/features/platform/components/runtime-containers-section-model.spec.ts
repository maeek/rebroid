import { describe, expect, it } from 'vitest'
import {
  buildContainersGridHref,
  canRunBulkContainerAction,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds,
  shouldStopContainerInBulkAction,
  summarizeContainerBulkActionResults
} from './runtime-containers-section-model'
import type { PlatformContainer } from '@/shared/contracts/platform'

const container = (overrides: Partial<PlatformContainer> = {}): PlatformContainer =>
  ({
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
  }) as PlatformContainer

describe('orchestrator containers section model', () => {
  it('builds compact container grid hrefs', () => {
    expect(
      buildContainersGridHref({
        gridQuery: { q: 'app', ownership: 'managed', sort: 'name:asc' },
        patch: { ownership: 'all' }
      })
    ).toBe('/runtime/containers?q=app&ownership=all&sort=name%3Aasc')
  })

  it('allows bulk actions only with at least one selected container', () => {
    expect(canRunBulkContainerAction([])).toBe(false)
    expect(canRunBulkContainerAction([container()])).toBe(true)
  })

  it('stops only running containers during stop bulk actions', () => {
    expect(shouldStopContainerInBulkAction(container({ state: 'running' }))).toBe(true)
    expect(shouldStopContainerInBulkAction(container({ state: 'exited' }))).toBe(false)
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
      [container({ id: 'a', orphaned: true }), container({ id: 'b', orphaned: false })],
      new Set(['existing'])
    )

    expect([...selectedIds]).toEqual(['existing', 'a'])
  })

  it('summarizes start, stop and remove bulk action results', () => {
    expect(summarizeContainerBulkActionResults([{ status: 'fulfilled', value: undefined }], 'start')).toEqual({
      title: 'Selected containers started'
    })
    expect(summarizeContainerBulkActionResults([{ status: 'fulfilled', value: undefined }], 'stop')).toEqual({
      title: 'Selected containers stopped'
    })
    expect(
      summarizeContainerBulkActionResults(
        [
          { status: 'fulfilled', value: undefined },
          { status: 'rejected', reason: new Error('failed') }
        ],
        'remove'
      )
    ).toEqual({
      title: 'Some containers could not be removed',
      description: '1 succeeded, 1 failed. failed',
      variant: 'danger'
    })
  })
})
