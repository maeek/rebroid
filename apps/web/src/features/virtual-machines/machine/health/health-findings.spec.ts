import { describe, expect, it } from 'vitest'
import { healthFindings, hostDiskShare, usableMemoryShare, usedShare } from './health-findings'
import type { VirtualMachineHealth } from '@/shared/contracts/virtual-machines'

const memory = (usableBytes: number | null, availableBytes: number | null): VirtualMachineHealth['memory'] => ({
  actualBytes: availableBytes,
  availableBytes,
  unusedBytes: null,
  usableBytes,
  diskCachesBytes: null,
  swapInBytes: null,
  swapOutBytes: null,
  majorFaults: null,
  residentBytes: null,
  updatedAtMs: null
})

const health = (overrides: Partial<VirtualMachineHealth> = {}): VirtualMachineHealth => ({
  running: true,
  disks: [],
  memory: memory(3_000, 4_000),
  messages: [],
  pendingChanges: 0,
  ...overrides
})

const running = { state: 'running', stateReason: 'booted' } as const

describe('health findings', () => {
  it('calls a running machine with nothing to report healthy', () => {
    expect(healthFindings(running, health()).map(finding => finding.kind)).toEqual(['healthy'])
  })

  it('says a stopped machine is stopped', () => {
    const findings = healthFindings(
      { state: 'shutoff', stateReason: 'shutdown' },
      health({ running: false, memory: null })
    )
    expect(findings.map(finding => finding.kind)).toEqual(['stopped'])
  })

  it('explains a pause after a disk error and names the disk, worst first', () => {
    const findings = healthFindings(
      { state: 'paused', stateReason: 'io-error' },
      health({
        pendingChanges: 2,
        disks: [
          {
            target: 'vda',
            device: 'disk',
            capacityBytes: 10,
            allocationBytes: 10,
            physicalBytes: 10,
            error: 'no-space'
          }
        ]
      })
    )
    expect(findings.map(finding => finding.kind)).toEqual(['ioPaused', 'diskFull', 'pending'])
    expect(findings[1]?.values).toEqual({ disk: 'vda' })
    expect(findings[2]?.values).toEqual({ count: 2 })
  })

  it('reports a crash, a watchdog pause and low memory', () => {
    expect(healthFindings({ state: 'crashed', stateReason: 'panicked' }, undefined)[0]?.kind).toBe('crashed')
    expect(healthFindings({ state: 'paused', stateReason: 'watchdog' }, undefined)[0]?.kind).toBe('watchdog')
    const low = healthFindings(running, health({ memory: memory(200, 4_000) }))
    expect(low).toEqual([{ id: 'memory', kind: 'memoryLow', tone: 'warning', values: { percent: '5' } }])
  })

  it('counts the hypervisor warnings by kind', () => {
    const findings = healthFindings(
      running,
      health({
        messages: [
          { kind: 'tainting', text: 'custom-argv' },
          { kind: 'deprecation', text: 'machine type' },
          { kind: 'deprecation', text: 'cpu model' }
        ]
      })
    )
    expect(findings.map(finding => [finding.kind, finding.values])).toEqual([
      ['tainted', { count: 1 }],
      ['deprecated', { count: 2 }]
    ])
  })
})

describe('shares', () => {
  it('needs both figures', () => {
    expect(usableMemoryShare(memory(null, 4_000))).toBeNull()
    expect(usableMemoryShare(memory(1_000, 0))).toBeNull()
    expect(usableMemoryShare(memory(1_000, 4_000))).toBe(0.25)
    expect(usedShare(5, null)).toBeNull()
    expect(usedShare(15, 10)).toBe(1)
    expect(hostDiskShare(5, 10)).toBe(0.5)
    expect(hostDiskShare(113, 90)).toBeNull()
  })
})
