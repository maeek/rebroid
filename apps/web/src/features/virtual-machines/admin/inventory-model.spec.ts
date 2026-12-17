import { describe, expect, it } from 'vitest'
import {
  allHosts,
  answeredHosts,
  failedHostNames,
  initialHostFilter,
  poolAllocationShare,
  sortInventory
} from './inventory-model'
import { previewNetworkReads } from './inventory-preview'

describe('inventory model', () => {
  it('keeps only a requested host that exists', () => {
    expect(initialHostFilter(previewNetworkReads, 'lab-1')).toBe('lab-1')
    expect(initialHostFilter(previewNetworkReads, 'gone')).toBe(allHosts)
    expect(initialHostFilter(previewNetworkReads, undefined)).toBe(allHosts)
  })

  it('separates hosts that answered from hosts whose read failed', () => {
    expect(answeredHosts(previewNetworkReads).map(host => host.hostId)).toEqual(['local', 'lab-1', 'lab-2', 'lab-3'])
    expect(failedHostNames(previewNetworkReads)).toEqual(['Lab 4'])
  })

  it('measures allocation against capacity and leaves an unknown capacity empty', () => {
    expect(poolAllocationShare({ capacityBytes: 200, allocationBytes: 50 })).toBe(0.25)
    expect(poolAllocationShare({ capacityBytes: 100, allocationBytes: 150 })).toBe(1)
    expect(poolAllocationShare({ capacityBytes: 0, allocationBytes: 0 })).toBeNull()
  })

  it('sorts text and numbers, descending on request', () => {
    const rows = [
      { name: 'b10', n: 1 },
      { name: 'b2', n: 3 },
      { name: 'a', n: 2 }
    ]
    const text = (row: (typeof rows)[number]) => row.name
    expect(sortInventory(rows, [{ id: 'name', desc: false }], text).map(row => row.name)).toEqual(['a', 'b2', 'b10'])
    expect(
      sortInventory(rows, [{ id: 'n', desc: true }], text, new Set(['n']), row => row.n).map(row => row.name)
    ).toEqual(['b2', 'a', 'b10'])
  })
})
