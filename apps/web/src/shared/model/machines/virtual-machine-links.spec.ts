import { describe, expect, it } from 'vitest'
import {
  isVirtualMachineRecentId,
  parseVirtualMachineRecentId,
  virtualMachineHref,
  virtualMachineRecentId,
  virtualMachineViewHref
} from './virtual-machine-links'

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'

describe('virtual machine links', () => {
  it('links a machine page by host and uuid', () => {
    expect(virtualMachineHref('lab 2', uuid)).toBe(`/machines/vm/lab%202/${uuid}`)
  })

  it('links each section of the machine page', () => {
    expect(virtualMachineViewHref('local', uuid, 'hardware')).toBe(`/machines/vm/local/${uuid}/hardware`)
    expect(virtualMachineViewHref('local', uuid, 'activity')).toBe(`/machines/vm/local/${uuid}/activity`)
    expect(virtualMachineViewHref('local', uuid)).toBe(`/machines/vm/local/${uuid}`)
  })

  it('round-trips a recent id, whatever characters the host id holds', () => {
    for (const hostId of ['local', 'lab-2', 'edge:22', 'a:b:c']) {
      expect(parseVirtualMachineRecentId(virtualMachineRecentId(hostId, uuid))).toEqual({ hostId, uuid })
    }
  })

  it('tells a machine id from a device id and from damaged ids', () => {
    expect(isVirtualMachineRecentId(virtualMachineRecentId('local', uuid))).toBe(true)
    expect(isVirtualMachineRecentId(uuid)).toBe(false)
    for (const id of ['vm:', 'vm:local', 'vm::' + uuid, `vm:local:`]) expect(parseVirtualMachineRecentId(id)).toBeNull()
  })
})
