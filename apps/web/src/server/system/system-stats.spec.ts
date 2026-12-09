import os from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getSystemStats, parseVmStat } from './system-stats'

beforeEach(() => {
  vi.spyOn(os, 'uptime').mockReturnValue(3599.8)
  vi.spyOn(os, 'loadavg').mockReturnValue([1.234, 0, 0])
  vi.spyOn(os, 'networkInterfaces').mockReturnValue({
    lo0: [
      { address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00', internal: true, cidr: '127.0.0.1/8' }
    ],
    en0: [
      {
        address: '192.168.1.20',
        netmask: '255.255.255.0',
        family: 'IPv4',
        mac: '01',
        internal: false,
        cidr: '192.168.1.20/24'
      },
      {
        address: 'fe80::1',
        netmask: 'ffff::',
        family: 'IPv6',
        mac: '01',
        internal: false,
        cidr: 'fe80::1/64',
        scopeid: 4
      }
    ]
  })
})

afterEach(() => vi.restoreAllMocks())

it('reports host metrics as numbers from one reading of each counter', () => {
  const model = { model: 'Example', speed: 2500, times: { idle: 10, user: 10, sys: 0, nice: 0, irq: 0 } }
  const cpus = vi.spyOn(os, 'cpus').mockReturnValueOnce([model]).mockReturnValue([])
  const total = vi.spyOn(os, 'totalmem').mockReturnValueOnce(1024).mockReturnValue(2048)
  const free = vi.spyOn(os, 'freemem').mockReturnValueOnce(256).mockReturnValue(512)
  const stats = getSystemStats()
  expect(stats).toMatchObject({
    cpu: 'Example',
    cpuCores: 1,
    loadAverage: 1.23,
    totalMemoryBytes: 1024,
    uptimeSeconds: 3599
  })
  expect(stats.availableMemoryBytes).toBeLessThanOrEqual(1024)
  expect(stats).not.toHaveProperty('homeDirectory')
  expect(stats.addresses).toEqual([{ name: 'en0', address: '192.168.1.20', cidr: '192.168.1.20/24', family: 'IPv4' }])
  for (const read of [cpus, total, free]) expect(read).toHaveBeenCalledOnce()
})

it('returns a CPU label when the host has no CPU inventory', () => {
  vi.spyOn(os, 'cpus').mockReturnValue([])
  expect(getSystemStats()).toMatchObject({ cpu: 'Unavailable', cpuCores: 0 })
})

it('counts reclaimable pages as available on macOS', () => {
  const output = [
    'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
    'Pages free:                               10.',
    'Pages active:                            500.',
    'Pages inactive:                           20.',
    'Pages speculative:                         5.',
    'Pages purgeable:                           3.'
  ].join('\n')
  expect(parseVmStat(output)).toBe(38 * 16384)
  expect(parseVmStat('unexpected')).toBeUndefined()
})
