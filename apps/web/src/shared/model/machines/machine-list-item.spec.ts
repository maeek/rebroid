import { describe, expect, it } from 'vitest'
import {
  isVirtualMachineHostCurrent,
  toVirtualMachineListItems,
  virtualMachineName,
  virtualMachineSearchText
} from './machine-list-item'
import { inventoryPreviewVirtualMachines as preview } from './virtual-machine-preview-data'

describe('toVirtualMachineListItems', () => {
  const items = toVirtualMachineListItems(preview.machines, preview.hosts, { 'another-owner': 'Alex Kim' })

  it('keeps only machines that have an owner', () => {
    expect(items.map(item => item.machine.name)).not.toContain('unowned-image')
    expect(items).toHaveLength(preview.machines.length - 1)
  })

  it('names a machine by its display name, else its libvirt name', () => {
    expect(virtualMachineName({ displayName: 'Build server', name: 'ci-runner-01' })).toBe('Build server')
    expect(virtualMachineName({ displayName: '  ', name: 'ci-runner-01' })).toBe('ci-runner-01')
    expect(items.find(item => item.machine.name === 'staging-db')?.name).toBe('staging-db')
  })

  it('gives each machine an id unique across hosts, its page and its host read state', () => {
    const lab = items.find(item => item.machine.name === 'lab-desktop')
    expect(lab).toMatchObject({ kind: 'vm', host: { hostId: 'lab-2', stale: true } })
    expect(lab?.href).toBe(`/machines/vm/lab-2/${lab?.machine.uuid}`)
    expect(new Set(items.map(item => item.id)).size).toBe(items.length)
  })

  it('knows the owner name of other owners', () => {
    expect(items.find(item => item.machine.name === 'guest-kiosk')?.ownerDisplayName).toBe('Alex Kim')
    expect(items.find(item => item.machine.name === 'staging-db')?.ownerDisplayName).toBeNull()
  })

  it('searches names, tags, the note and the host', () => {
    const build = items.find(item => item.machine.name === 'ci-runner-01')
    expect(virtualMachineSearchText(build!)).toContain('build server')
    expect(virtualMachineSearchText(build!)).toContain('ci-runner-01')
    expect(virtualMachineSearchText(build!)).toContain('linux')
    expect(virtualMachineSearchText(build!)).toContain('nightly builds')
    expect(virtualMachineSearchText(build!)).toContain('local')
  })

  it('trusts a host only while it answers', () => {
    expect(isVirtualMachineHostCurrent(preview.hosts[0])).toBe(true)
    expect(isVirtualMachineHostCurrent(preview.hosts[1])).toBe(false)
    expect(isVirtualMachineHostCurrent(undefined)).toBe(false)
  })
})
