import { describe, expect, it } from 'vitest'
import {
  isVirtualMachineRunning,
  isVirtualMachineStartable,
  virtualMachinePowerActions
} from './virtual-machine-power-actions'

const all = { start: true, stop: true, restart: true }
const none = { start: false, stop: false, restart: false }

describe('virtualMachinePowerActions', () => {
  it.each([
    ['running', ['shutdown', 'reboot', 'pause', 'force-off', 'reset']],
    ['blocked', ['shutdown', 'reboot', 'pause', 'force-off', 'reset']],
    ['paused', ['resume', 'force-off', 'reset']],
    ['shutting-down', ['force-off']],
    ['shutoff', ['start']],
    ['crashed', ['start']],
    ['suspended', ['force-off']],
    ['unknown', []]
  ] as const)('offers a %s machine %j', (state, actions) => {
    expect(virtualMachinePowerActions(state, all)).toEqual(actions)
  })

  it('offers nothing without the abilities', () => {
    expect(virtualMachinePowerActions('running', none)).toEqual([])
    expect(virtualMachinePowerActions('shutoff', none)).toEqual([])
  })

  it('splits the actions by the ability each needs', () => {
    expect(virtualMachinePowerActions('running', { ...none, stop: true })).toEqual(['shutdown', 'pause', 'force-off'])
    expect(virtualMachinePowerActions('running', { ...none, restart: true })).toEqual(['reboot', 'reset'])
    expect(virtualMachinePowerActions('paused', { ...none, start: true })).toEqual(['resume'])
  })

  it('names the machines a bulk Start or Shut down applies to', () => {
    expect(isVirtualMachineRunning('running')).toBe(true)
    expect(isVirtualMachineRunning('blocked')).toBe(true)
    expect(isVirtualMachineRunning('paused')).toBe(false)
    expect(isVirtualMachineStartable('shutoff')).toBe(true)
    expect(isVirtualMachineStartable('crashed')).toBe(true)
    expect(isVirtualMachineStartable('paused')).toBe(false)
  })
})
