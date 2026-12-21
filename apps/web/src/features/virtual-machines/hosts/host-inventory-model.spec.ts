import { describe, expect, it } from 'vitest'
import { attentionItems, machineSummary, networkSummary, poolSummary } from './host-inventory-model'
import type {
  VirtualMachineNetwork,
  VirtualMachineStoragePoolList,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

const machine = (state: VirtualMachineSummary['state'], extra: Partial<VirtualMachineSummary> = {}) =>
  ({ hostId: 'h', uuid: state, name: state, state, vcpus: 2, memoryBytes: 1024, ...extra }) as VirtualMachineSummary
const network = (extra: Partial<VirtualMachineNetwork>) =>
  ({
    hostId: 'h',
    uuid: 'n',
    name: 'n',
    state: 'active',
    autostart: true,
    forward: 'nat',
    ...extra
  }) as VirtualMachineNetwork
type Pool = VirtualMachineStoragePoolList['pools'][number]
const pool = (extra: Partial<Pool>) =>
  ({
    hostId: 'h',
    uuid: 'p',
    name: 'p',
    state: 'running',
    autostart: true,
    capacityBytes: 100,
    allocationBytes: 40,
    ...extra
  }) as Pool

describe('host inventory', () => {
  it('counts machines by state and sums what the running ones hold', () => {
    const summary = machineSummary([machine('running'), machine('blocked'), machine('shutoff'), machine('crashed')])
    expect(summary.counts).toEqual({ running: 2, paused: 0, off: 1, crashed: 1, other: 0 })
    expect(summary.runningVcpus).toBe(4)
    expect(summary.runningMemoryBytes).toBe(2048)
  })

  it('counts networks and pools', () => {
    const networks = networkSummary([network({}), network({ state: 'inactive', forward: null, autostart: false })])
    expect(networks).toMatchObject({ total: 2, active: 1, autostart: 1 })
    expect(networks.forwards).toEqual([
      ['isolated', 1],
      ['nat', 1]
    ])
    expect(poolSummary([pool({}), pool({ state: 'degraded' })])).toMatchObject({
      counts: { running: 1, degraded: 1, inactive: 0 },
      allocationBytes: 80,
      capacityBytes: 200
    })
  })

  it('lists crashed machines, broken pools and networks that did not start', () => {
    const items = attentionItems({
      machines: [machine('crashed'), machine('running')],
      networks: [network({ state: 'inactive' }), network({ state: 'inactive', autostart: false })],
      pools: [pool({ state: 'inaccessible' })]
    })
    expect(items.map(item => `${item.kind}:${item.problem}`)).toEqual([
      'machine:crashed',
      'pool:inaccessible',
      'network:inactiveAutostart'
    ])
  })
})
