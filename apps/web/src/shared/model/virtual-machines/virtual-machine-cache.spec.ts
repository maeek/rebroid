import { describe, expect, it } from 'vitest'
import { applyEventToConsoles, applyEventToMachines } from './virtual-machine-cache'
import type { HostReadStatus, VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

const host = (hostId: string, overrides: Partial<HostReadStatus> = {}): HostReadStatus => ({
  hostId,
  name: hostId,
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null,
  ...overrides
})
const machine = (hostId: string, uuid: string, name = uuid) => ({ hostId, uuid, name }) as VirtualMachineSummary

const list: VirtualMachineList = {
  hosts: [host('a'), host('b')],
  machines: [machine('a', '1'), machine('a', '2'), machine('b', '3')]
}

describe('applyEventToMachines', () => {
  it('replaces everything with a snapshot', () => {
    const next = applyEventToMachines(list, { kind: 'snapshot', hosts: [host('c')], machines: [machine('c', '9')] })
    expect(next).toEqual({ hosts: [host('c')], machines: [machine('c', '9')] })
  })

  it('builds the list from a snapshot when nothing is cached yet', () => {
    expect(applyEventToMachines(undefined, { kind: 'snapshot' })).toEqual({ hosts: [], machines: [] })
  })

  it('leaves an unknown list unknown for one machine or host', () => {
    expect(applyEventToMachines(undefined, { kind: 'machine', machine: machine('a', '1') })).toBeUndefined()
    expect(applyEventToMachines(undefined, { kind: 'host-machines', host: host('a'), machines: [] })).toBeUndefined()
  })

  it('updates one host read state and keeps the machines', () => {
    const next = applyEventToMachines(list, { kind: 'host', host: host('a', { stale: true }) })
    expect(next?.hosts[0]?.stale).toBe(true)
    expect(next?.machines).toBe(list.machines)
  })

  it('adds a host it has not seen', () => {
    expect(applyEventToMachines(list, { kind: 'host', host: host('c') })?.hosts).toHaveLength(3)
  })

  it('replaces one host machines and read state', () => {
    const next = applyEventToMachines(list, {
      kind: 'host-machines',
      host: host('a', { refreshedAt: '2026-12-17T10:00:00Z' }),
      machines: [machine('a', '4')]
    })
    expect(next?.machines.map(item => item.uuid).sort()).toEqual(['3', '4'])
    expect(next?.hosts[0]?.refreshedAt).toBe('2026-12-17T10:00:00Z')
  })

  it('replaces a machine in place and appends a new one', () => {
    const renamed = applyEventToMachines(list, { kind: 'machine', machine: machine('a', '2', 'renamed') })
    expect(renamed?.machines.map(item => item.name)).toEqual(['1', 'renamed', '3'])
    const added = applyEventToMachines(list, { kind: 'machine', machine: machine('b', '7') })
    expect(added?.machines).toHaveLength(4)
  })

  it('removes a machine by host and uuid', () => {
    const next = applyEventToMachines(list, { kind: 'machine-removed', hostId: 'a', uuid: '1' })
    expect(next?.machines.map(item => item.uuid)).toEqual(['2', '3'])
  })

  it('leaves the list alone for console events and incomplete events', () => {
    expect(applyEventToMachines(list, { kind: 'console', hostId: 'a', uuid: '1' })).toBe(list)
    expect(applyEventToMachines(list, { kind: 'machine' })).toBe(list)
    expect(applyEventToMachines(list, { kind: 'host' })).toBe(list)
  })
})

describe('applyEventToConsoles', () => {
  const held = { automation: 'active', viewerInput: 'block' } as const
  const idle = { automation: 'idle', viewerInput: 'allow' } as const

  it('takes the held consoles from a snapshot, and none when it names none', () => {
    expect(
      applyEventToConsoles({}, { kind: 'snapshot', consoles: [{ hostId: 'a', uuid: '1', console: held }] })
    ).toEqual({
      'a/1': held
    })
    expect(applyEventToConsoles({ 'a/1': held }, { kind: 'snapshot' })).toEqual({})
  })

  it('sets one console and clears it with the machine', () => {
    const set = applyEventToConsoles({ 'a/1': held }, { kind: 'console', hostId: 'a', uuid: '1', console: idle })
    expect(set).toEqual({ 'a/1': idle })
    expect(applyEventToConsoles(set, { kind: 'machine-removed', hostId: 'a', uuid: '1' })).toEqual({})
  })

  it('ignores events that carry no console state', () => {
    const current = { 'a/1': held }
    expect(applyEventToConsoles(current, { kind: 'host', host: host('a') })).toBe(current)
  })
})
