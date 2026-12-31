import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SystemResourcesContent } from './system-resources-content'
import type { SystemStats } from '@/shared/contracts/system-stats'

const stats: SystemStats = {
  hostname: 'lab-host',
  platform: 'darwin',
  architecture: 'arm64',
  cpu: 'Apple M4 Pro',
  cpuCores: 14,
  cpuUsagePercent: 38.4,
  loadAverage: 6.3,
  totalMemoryBytes: 24 * 1024 ** 3,
  availableMemoryBytes: 6 * 1024 ** 3,
  uptimeSeconds: 10 * 86_400,
  osRelease: '25.2.0',
  nodeVersion: '24.4.0',
  rebroidVersion: 'v1.0.0',
  timeZone: 'Europe/Warsaw',
  addresses: [{ name: 'en0', address: '192.168.1.20', cidr: '192.168.1.20/24', family: 'IPv4' }],
  cpuHistory: [
    ['2026-12-09T10:00:00Z', 20],
    ['2026-12-09T10:00:01Z', 38.4]
  ]
}

describe('resource outage scope', () => {
  it('names the running Rebroid release in the host details', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resourcesError
      />
    )
    const host = screen.getByRole('region', { name: 'This host' })
    expect(host).toHaveTextContent('Rebroidv1.0.0')
  })
})
