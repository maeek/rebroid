import { describe, expect, it } from 'vitest'
import { allHosts, answeredHosts, failedHostNames, initialHostFilter, poolAllocationShare } from './inventory-model'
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
})
