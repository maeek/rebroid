import { describe, expect, it } from 'vitest'
import { isModelDownloadActive } from './ai-model-download'
import { canShowLiveSnapshot, isAppStartable } from './applications/app-gallery-status'
import { isActiveRunStatus } from './automation-run-status'
import { isContainerRunning } from './platform/container-state'

describe('status predicates', () => {
  it.each([
    ['queued', true],
    ['running', true],
    ['success', false],
    ['failed', false],
    ['canceled', false],
    ['unknown', false]
  ])('treats run status %s as active: %s', (status, expected) => {
    expect(isActiveRunStatus(status)).toBe(expected)
  })

  it.each([
    ['stopped', true],
    ['error', true],
    ['running', false],
    ['provisioning', false],
    ['removing', false],
    [undefined, false],
    [null, false]
  ] as const)('treats app status %s as startable: %s', (status, expected) => {
    expect(isAppStartable(status)).toBe(expected)
  })

  it.each([
    ['running', true, true],
    ['running', false, false],
    ['running', undefined, false],
    ['stopped', true, false],
    [undefined, true, false]
  ] as const)('shows a live snapshot (status=%s, canViewSnapshot=%s) -> %s', (status, canViewSnapshot, expected) => {
    expect(canShowLiveSnapshot({ status, canViewSnapshot })).toBe(expected)
  })

  it.each([
    ['queued', true],
    ['running', true],
    ['completed', false],
    ['failed', false]
  ] as const)('treats model download %s as active: %s', (status, expected) => {
    expect(isModelDownloadActive({ status })).toBe(expected)
  })

  it.each([
    [{ state: 'running' }, true],
    [{ state: 'exited' }, false],
    [{}, false],
    [null, false],
    [undefined, false]
  ])('treats container %o as running: %s', (container, expected) => {
    expect(isContainerRunning(container)).toBe(expected)
  })
})
