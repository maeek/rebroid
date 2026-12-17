import { describe, expect, it } from 'vitest'
import { lifecycleActionsFor, machineTitle, quickActionFor } from './raw-machine-model'

describe('raw machine lifecycle actions', () => {
  it('offers what libvirt accepts in each state', () => {
    expect(lifecycleActionsFor('running')).toEqual(['shutdown', 'reboot', 'pause', 'force-off', 'reset'])
    expect(lifecycleActionsFor('paused')).toEqual(['resume', 'force-off'])
    expect(lifecycleActionsFor('shutoff')).toEqual(['start'])
    expect(lifecycleActionsFor('crashed')).toEqual(['start'])
    expect(lifecycleActionsFor('shutting-down')).toEqual(['force-off'])
    expect(lifecycleActionsFor('unknown')).toEqual([])
  })

  it('stops offering Shut down once one is in flight', () => {
    expect(lifecycleActionsFor('running', true)).not.toContain('shutdown')
    expect(quickActionFor('running', true)).toBeNull()
  })

  it('picks Start when stopped and Shut down when running', () => {
    expect(quickActionFor('shutoff')).toBe('start')
    expect(quickActionFor('running')).toBe('shutdown')
    expect(quickActionFor('paused')).toBeNull()
  })

  it('titles a machine by its display name, else its libvirt name', () => {
    expect(machineTitle({ name: 'vm-1', displayName: 'Build' })).toBe('Build')
    expect(machineTitle({ name: 'vm-1', displayName: null })).toBe('vm-1')
  })
})
