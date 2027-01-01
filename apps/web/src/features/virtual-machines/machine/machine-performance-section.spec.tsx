import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachinePerformanceSection } from './machine-performance-section'
import type { MachineMetrics } from '@/shared/contracts/metrics'
import type { VirtualMachineStatsSample } from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const metrics: MachineMetrics = {
  from: '2026-12-28T12:00:00.000Z',
  to: '2026-12-28T13:00:00.000Z',
  bucketSeconds: 30,
  retentionDays: null,
  state: 'unsupported',
  at: [],
  history: {
    cpuPercent: [],
    memoryBytes: [],
    memoryTotalBytes: [],
    receivedBytesPerSecond: [],
    sentBytesPerSecond: [],
    readBytesPerSecond: [],
    writtenBytesPerSecond: []
  }
}

const show = (hostKind: 'agent' | 'ssh', state: 'running' | 'shutoff') =>
  render(
    <MachinePerformanceSection
      hostId='host-1'
      hostKind={hostKind}
      uuid={uuid}
      state={state}
    />,
    { wrapper: QueryClientWrapper }
  )

describe('MachinePerformanceSection', () => {
  // Without a body it would return the mock, which Vitest then calls as the clean-up of the hook.
  beforeEach(() => {
    vi.mocked(getBff).mockReset().mockResolvedValue(metrics)
  })

  it('shows the past of a machine that is off, or that its agent is too old for it', async () => {
    show('agent', 'shutoff')
    expect(await screen.findByText(/too old to report/)).toBeInTheDocument()
    expect(vi.mocked(getBff).mock.calls[0][0]).toBe(
      `/api/bff/virtual-machines/machines/host-1/${uuid}/metrics?range=1h`
    )
    expect(screen.queryByRole('radio', { name: 'Live' })).not.toBeInTheDocument()
  })

  it('offers no past on a host over SSH', () => {
    vi.mocked(getBff).mockResolvedValue({ host: { state: 'connected' }, stats: null })
    show('ssh', 'running')
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(vi.mocked(getBff).mock.calls.every(([path]) => path.endsWith('/stats'))).toBe(true)
  })

  it('starts the live graph with what was measured before, and not at 0%', async () => {
    const sampledAtMs = Date.parse('2026-12-28T13:00:20.000Z')
    const stats: VirtualMachineStatsSample = {
      sampledAtMs,
      cpuTimeNs: 9e9,
      vcpus: 2,
      memory: { currentBytes: 1024, maximumBytes: 1024, availableBytes: 1024, usedBytes: 512, residentBytes: 512 },
      disks: [],
      interfaces: []
    }
    const at = [sampledAtMs / 1000 - 60, sampledAtMs / 1000 - 30]
    const idle = [0, 0]
    const past: MachineMetrics = {
      ...metrics,
      state: 'measured',
      at,
      history: {
        cpuPercent: [20, 42],
        memoryBytes: [512, 512],
        memoryTotalBytes: [1024, 1024],
        receivedBytesPerSecond: idle,
        sentBytesPerSecond: idle,
        readBytesPerSecond: idle,
        writtenBytesPerSecond: idle
      }
    }
    vi.mocked(getBff).mockImplementation(async path =>
      path.endsWith('/stats') ? { host: { state: 'connected' }, stats } : past
    )
    show('agent', 'running')
    expect(await screen.findByText('42.0%')).toBeInTheDocument()
    expect(await screen.findByText('2 virtual CPUs · peak 42.0%')).toBeInTheDocument()
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument()
  })
})
