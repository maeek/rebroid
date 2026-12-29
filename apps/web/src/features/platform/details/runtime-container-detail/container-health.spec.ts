import { describe, expect, it } from 'vitest'
import { readHealthVerdict } from './container-health'
import type { ContainerInspectHealth } from '../inspect/docker-inspect'

const run = (exitCode: number) => ({ start: null, durationMs: null, exitCode, output: null })
const health = (changes: Partial<ContainerInspectHealth> = {}): ContainerInspectHealth => ({
  status: 'healthy',
  failingStreak: 0,
  test: 'check',
  intervalMs: 30_000,
  timeoutMs: 30_000,
  startPeriodMs: 0,
  retries: 3,
  runs: [run(0)],
  ...changes
})

describe('container health', () => {
  it('reads what Docker says while the container runs', () => {
    expect(readHealthVerdict(health(), true)).toEqual({ verdict: 'healthy', tone: 'success', latestFailure: -1 })
    expect(readHealthVerdict(health({ status: 'starting' }), true).verdict).toBe('starting')
    expect(readHealthVerdict(health({ status: null, runs: [] }), true).verdict).toBe('unchecked')
    expect(readHealthVerdict(health({ status: 'unhealthy', failingStreak: 3 }), true)).toMatchObject({
      verdict: 'unhealthy',
      tone: 'danger'
    })
  })

  it('warns of failures before Docker gives up on the container', () => {
    expect(readHealthVerdict(health({ failingStreak: 1, runs: [run(1), run(0)] }), true)).toEqual({
      verdict: 'failing',
      tone: 'warning',
      latestFailure: 0
    })
  })

  it('finds the newest failed check, also one that Docker ended itself', () => {
    expect(readHealthVerdict(health({ runs: [run(0), run(-1), run(1)] }), true).latestFailure).toBe(1)
  })

  it('does not repeat the last answer for a container that no longer runs', () => {
    expect(readHealthVerdict(health({ status: 'unhealthy', failingStreak: 3 }), false).verdict).toBe('idle')
  })
})
