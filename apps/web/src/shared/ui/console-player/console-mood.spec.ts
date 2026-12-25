import { describe, expect, it } from 'vitest'
import { consoleMood } from './console-mood'
import type { ConsolePhase } from './use-console-connection'

const mood = (overrides: Partial<Parameters<typeof consoleMood>[0]>) =>
  consoleMood({ block: null, phase: { kind: 'disconnected' }, starting: false, painted: false, ...overrides })

const closed = (closure: string) => ({ kind: 'closed', closure }) as ConsolePhase

describe('consoleMood', () => {
  it('sleeps with a stopped machine and wakes once it starts', () => {
    expect(mood({ block: 'stopped' })).toBe('asleep')
    expect(mood({ block: 'stopped', starting: true })).toBe('tuning')
    expect(mood({ block: 'unreachable', starting: true })).toBe('lost')
  })

  it('goes live with the first picture, not with the connection', () => {
    const phase = { kind: 'connected' } as ConsolePhase
    expect(mood({ phase })).toBe('tuning')
    expect(mood({ phase, painted: true })).toBe('live')
  })

  it('takes an ending nobody has to fix calmly', () => {
    expect(mood({ phase: closed('idle') })).toBe('adrift')
    expect(mood({ phase: closed('identity_changed') })).toBe('adrift')
    expect(mood({ phase: closed('machine_stopped') })).toBe('asleep')
    expect(mood({ phase: closed('protocol_error') })).toBe('lost')
  })

  it('drifts while it waits for an answer, unless the machine itself is not there', () => {
    const phase = { kind: 'minting', after: null } as ConsolePhase
    expect(mood({ phase, prompted: true })).toBe('adrift')
    expect(mood({ phase, prompted: true, block: 'stopped' })).toBe('asleep')
  })
})
