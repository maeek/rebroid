import { describe, expect, it } from 'vitest'
import { previewList } from './raw-machines-preview'
import { filterRawMachines, machineTitle, noRawMachineFilters, restartNeededFilter } from './raw-machine-model'

describe('raw machine model', () => {
  it('titles a machine by its display name, else its libvirt name', () => {
    expect(machineTitle({ name: 'vm-1', displayName: 'Build' })).toBe('Build')
    expect(machineTitle({ name: 'vm-1', displayName: null })).toBe('vm-1')
  })

  it('finds the machines whose saved settings wait for a restart', () => {
    const [first, ...others] = previewList.machines
    const machines = [{ ...first, restartNeeded: true }, ...others]
    const found = filterRawMachines(machines, { ...noRawMachineFilters, state: restartNeededFilter })
    expect(found.map(({ uuid }) => uuid)).toEqual([first.uuid])
  })
})
