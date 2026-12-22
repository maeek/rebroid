import { describe, expect, it } from 'vitest'
import {
  changeOf,
  changeSize,
  cpuListText,
  draftOf,
  problemPlaces,
  rateKey,
  sideOf,
  tuningScopeOf
} from './tuning-model'
import type { VirtualMachineTuning } from '@/shared/contracts/virtual-machines'

const pair = <T>(live: T | null, config: T | null) => ({ live, config })

const tuning = (overrides: Partial<VirtualMachineTuning> = {}): VirtualMachineTuning =>
  ({
    running: true,
    persistent: true,
    host: { cpuCount: 8, onlineCpus: [0, 1, 2, 3, 4, 5, 6, 7], numaCells: [], hugePages: null },
    vcpus: pair({ current: 2, maximum: 4 }, { current: 2, maximum: 4 }),
    vcpuPins: pair(
      [
        { vcpu: 0, cpus: [0, 1, 2, 3, 4, 5, 6, 7] },
        { vcpu: 1, cpus: [0, 1, 2, 3, 4, 5, 6, 7] }
      ],
      []
    ),
    vcpuPlacement: [{ vcpu: 0, state: 'running', cpu: 3, cpuTimeNs: 1 }],
    emulatorPin: pair([], []),
    iothreads: pair([{ id: 1, cpus: [] }], [{ id: 1, cpus: [] }]),
    scheduler: { type: 'posix', parameters: pair({ cpuShares: 1024, vcpuPeriod: 100000, vcpuQuota: -1 }, null) },
    memoryLimits: pair({ hardLimitKib: null }, {}),
    balloon: pair({ currentKib: 2097152, maximumKib: 4194304 }, { currentKib: 2097152, maximumKib: 4194304 }),
    memoryStatsPeriod: pair(0, 0),
    numa: pair(null, null),
    interfaces: [
      {
        mac: '52:54:00:00:00:01',
        target: 'vnet0',
        bandwidth: pair({ inbound: null, outbound: null }, null)
      }
    ],
    disks: [{ target: 'vda', device: 'disk', ioTune: pair({ limits: {}, groupName: null }, null) }],
    lifecycle: pair(
      { onPoweroff: 'destroy', onReboot: 'restart', onCrash: 'destroy', onLockfailure: null },
      { onPoweroff: 'destroy', onReboot: 'restart', onCrash: 'destroy', onLockfailure: null }
    ),
    ...overrides
  }) as VirtualMachineTuning

describe('tuning model', () => {
  it('applies to the running machine and its next start, or only the next start when it is off', () => {
    expect(tuningScopeOf(tuning())).toBe('both')
    expect(tuningScopeOf(tuning({ running: false }))).toBe('config')
    expect(tuningScopeOf(tuning({ persistent: false }))).toBe('live')
    expect(sideOf('both', tuning())).toBe('live')
    expect(sideOf('config', tuning())).toBe('config')
  })

  it('sends nothing when nothing changed', () => {
    const value = tuning()
    const saved = draftOf(value, 'live')
    const change = changeOf(value, saved, saved, 'live')
    expect(change).toEqual({ scope: 'live' })
    expect(changeSize(change)).toBe(0)
  })

  it('sends only the parts that changed', () => {
    const value = tuning()
    const saved = draftOf(value, 'live')
    const change = changeOf(
      value,
      saved,
      {
        ...saved,
        vcpus: 3,
        vcpuPins: { ...saved.vcpuPins, 1: [2] },
        iothreads: [1, 2],
        vcpuCapPercent: 50,
        memoryLimits: { ...saved.memoryLimits, hardLimitKib: 4194304 },
        lifecycle: { ...saved.lifecycle, crash: 'preserve' }
      },
      'both'
    )
    expect(change).toEqual({
      scope: 'both',
      vcpus: 3,
      vcpuPins: [{ vcpu: 1, cpus: [2] }],
      addIothreads: [2],
      scheduler: { vcpuPeriod: 100000, vcpuQuota: 50000 },
      memoryLimits: { hardLimitKib: 4194304 },
      lifecycle: { crash: 'preserve' }
    })
    expect(changeSize(change)).toBe(7)
  })

  it('unpins a row by allowing every host CPU, and lifts a CPU cap with -1', () => {
    const value = tuning({
      scheduler: { type: 'posix', parameters: pair({ vcpuPeriod: 100000, vcpuQuota: 25000 }, null) }
    })
    const saved = draftOf(value, 'live')
    saved.vcpuPins = { 0: [1], 1: [] }
    const change = changeOf(value, saved, { ...saved, vcpuPins: { 0: [], 1: [] }, vcpuCapPercent: null }, 'live')
    expect(change.vcpuPins).toEqual([{ vcpu: 0, cpus: [0, 1, 2, 3, 4, 5, 6, 7] }])
    expect(change.scheduler).toEqual({ vcpuPeriod: 100000, vcpuQuota: -1 })
  })

  it('sets interface limits and leaves an unchanged direction out', () => {
    const value = tuning()
    const saved = draftOf(value, 'live')
    const change = changeOf(
      value,
      saved,
      {
        ...saved,
        interfaces: { '52:54:00:00:00:01': { inbound: { average: 1000, peak: 0, burst: 0 }, outbound: null } }
      },
      'live'
    )
    expect(change.interfaces).toEqual([{ mac: '52:54:00:00:00:01', inbound: { average: 1000, peak: 0, burst: 0 } }])
  })

  it('finds where the fields with a problem are', () => {
    const range = { min: 1, max: 2 }
    expect(problemPlaces({})).toEqual({ cpu: false, ram: false, macs: new Set() })
    expect(problemPlaces({ vcpuCapPercent: range })).toMatchObject({ cpu: true, ram: false })
    for (const key of ['memoryLimits.hardLimitKib', 'memoryStatsPeriod', 'numaNodes']) {
      expect(problemPlaces({ [key]: range })).toMatchObject({ cpu: false, ram: true })
    }
    expect(problemPlaces({ [rateKey('52:54:00:00:00:0A', 'inbound', 'peak')]: range })).toEqual({
      cpu: false,
      ram: false,
      macs: new Set(['52:54:00:00:00:0a'])
    })
  })

  it('writes compact CPU lists', () => {
    expect(cpuListText([0, 1, 2, 3, 6, 8, 9])).toBe('0-3,6,8-9')
    expect(cpuListText([5])).toBe('5')
  })
})
