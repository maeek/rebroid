import { describe, expect, it } from 'vitest'
import { virtualMachineState } from './virtual-machine-state'

type Input = Parameters<typeof virtualMachineState>[0]

const summary = (state: Input['state'], stateReason: Input['stateReason'] = 'unknown'): Input => ({
  state,
  stateReason
})

describe('virtualMachineState', () => {
  it('gives a paused machine its reason', () => {
    expect(virtualMachineState(summary('paused', 'io-error')).reasonKey).toBe('io-error')
  })
})
