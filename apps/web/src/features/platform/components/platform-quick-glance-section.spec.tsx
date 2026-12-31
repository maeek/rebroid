import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PlatformCapacityContent } from './platform-quick-glance-section'
import type { SystemResources } from '@/shared/contracts/system-resources'

const resources: SystemResources = {
  hostMemoryBytes: null,
  hostCpuCores: null,
  dockerRootAvailableBytes: null,
  containersTotal: 3,
  containersRunning: 2,
  containersStopped: 1,
  managedContainersCpuUsagePercent: 12,
  managedContainersMemoryUsageBytes: 1024,
  containerStatsCollectedAt: null,
  containerStatsSampled: 2,
  containers: []
}

describe('overview capacity failures', () => {
  it('shows partial coverage and displays unavailable values when every sample is missing', () => {
    const { rerender } = render(<PlatformCapacityContent resources={{ ...resources, containerStatsSampled: 1 }} />)
    expect(screen.getByText('Sampled 1 of 2 running containers.')).toBeVisible()
    expect(screen.getByText('12.0%')).toBeVisible()

    rerender(<PlatformCapacityContent resources={{ ...resources, containerStatsSampled: 0 }} />)
    expect(screen.getByText('Sampled 0 of 2 running containers.')).toBeVisible()
    expect(screen.getAllByText('Unavailable')).toHaveLength(2)
    expect(screen.queryByText('12.0%')).toBeNull()
  })
})
