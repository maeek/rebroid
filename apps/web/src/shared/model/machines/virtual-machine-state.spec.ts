import { describe, expect, it } from 'vitest'
import { virtualMachineState } from './virtual-machine-state'

type Input = Parameters<typeof virtualMachineState>[0]

const summary = (state: Input['state'], stateReason: Input['stateReason'] = 'unknown'): Input => ({
  state,
  stateReason
})

describe('virtualMachineState', () => {
  it.each([
    ['running', 'running', 'success'],
    ['blocked', 'running', 'success'],
    ['paused', 'paused', 'warning'],
    ['shutting-down', 'shuttingDown', 'info'],
    ['shutoff', 'stopped', 'neutral'],
    ['crashed', 'crashed', 'danger'],
    ['suspended', 'suspended', 'warning'],
    ['unknown', 'unknown', 'neutral']
  ] as const)('maps %s to %s with the %s tone', (state, labelKey, tone) => {
    expect(virtualMachineState(summary(state))).toEqual({ labelKey, tone, reasonKey: undefined, stale: false })
  })

  it('gives a paused machine its reason', () => {
    expect(virtualMachineState(summary('paused', 'io-error')).reasonKey).toBe('io-error')
  })

  it('leaves out a reason that is not worth showing, and any reason on another state', () => {
    expect(virtualMachineState(summary('paused', 'unpaused')).reasonKey).toBeUndefined()
    expect(virtualMachineState(summary('running', 'booted')).reasonKey).toBeUndefined()
  })

  it('shows a requested shutdown as shutting down until the machine stops', () => {
    expect(virtualMachineState(summary('running'), { inFlightShutdown: true })).toMatchObject({
      labelKey: 'shuttingDown',
      tone: 'info'
    })
    expect(virtualMachineState(summary('shutoff'), { inFlightShutdown: true }).labelKey).toBe('stopped')
    expect(virtualMachineState(summary('crashed'), { inFlightShutdown: true }).labelKey).toBe('crashed')
  })

  it('mutes the state of a stale host and keeps its label', () => {
    expect(virtualMachineState(summary('running'), { stale: true })).toEqual({
      labelKey: 'running',
      tone: 'muted',
      reasonKey: undefined,
      stale: true
    })
  })
})
