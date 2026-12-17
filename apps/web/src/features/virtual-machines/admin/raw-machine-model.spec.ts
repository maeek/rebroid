import { describe, expect, it } from 'vitest'
import { machineTitle } from './raw-machine-model'

describe('raw machine model', () => {
  it('titles a machine by its display name, else its libvirt name', () => {
    expect(machineTitle({ name: 'vm-1', displayName: 'Build' })).toBe('Build')
    expect(machineTitle({ name: 'vm-1', displayName: null })).toBe('vm-1')
  })
})
