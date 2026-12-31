import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { HostUsageHistory } from './host-usage-history'
import type { HostMetrics } from '@/shared/contracts/metrics'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const start = Date.UTC(2026, 11, 28, 12) / 1000
const none = [null, null, null]
const metrics = (changes: Partial<HostMetrics> = {}): HostMetrics => ({
  from: new Date(start * 1000).toISOString(),
  to: new Date((start + 3600) * 1000).toISOString(),
  bucketSeconds: 30,
  retentionDays: 7,
  at: [start, start + 30, start + 60],
  state: 'measured',
  now: {
    measuredAt: new Date((start + 60) * 1000).toISOString(),
    cpuCount: 8,
    uptimeSeconds: 100,
    cpuPercent: 42,
    memoryUsedBytes: 4 * 1024 ** 3,
    memoryTotalBytes: 16 * 1024 ** 3,
    load1: 1.5,
    load5: 1,
    load15: 1,
    diskUsedBytes: 30,
    diskTotalBytes: 100,
    receivedBytesPerSecond: null,
    sentBytesPerSecond: null,
    cpuCelsius: 61,
    memoryCelsius: null,
    diskCelsius: null,
    gpuCelsius: null,
    disks: [{ device: '/dev/sda1', usedBytes: 30, totalBytes: 100 }],
    temperatures: [{ kind: 'cpu', sensor: 'k10temp Tctl', celsius: 61 }]
  },
  history: {
    cpuPercent: [10, 20, 42],
    memoryUsedBytes: [1, 2, 3],
    memoryTotalBytes: [10, 10, 10],
    load1: [1, 1, 1],
    load5: none,
    load15: none,
    diskUsedBytes: [30, 30, 30],
    diskTotalBytes: [100, 100, 100],
    receivedBytesPerSecond: none,
    sentBytesPerSecond: none,
    cpuCelsius: [50, 55, 61],
    memoryCelsius: none,
    diskCelsius: none,
    gpuCelsius: none
  },
  ...changes
})

const show = (data: HostMetrics) => {
  vi.mocked(getBff).mockResolvedValue(data)
  render(
    <HostUsageHistory
      hostId='local'
      range='1h'
      switcher={<button>Range</button>}
    />,
    { wrapper: QueryClientWrapper }
  )
}

describe('HostUsageHistory', () => {
  beforeEach(() => vi.clearAllMocks())

  it('dashes the second line of a pair, also when the first was never measured', async () => {
    const data = metrics()
    show(
      metrics({
        now: { ...data.now!, cpuCelsius: null, gpuCelsius: 48, receivedBytesPerSecond: 10, sentBytesPerSecond: 20 },
        history: {
          ...data.history,
          cpuCelsius: none,
          gpuCelsius: [40, 45, 48],
          receivedBytesPerSecond: [10, 10, 10],
          sentBytesPerSecond: [20, 20, 20]
        }
      })
    )
    const dashes = (name: string) =>
      within(screen.getByRole('slider', { name }))
        .getAllByTestId('history-line')
        .map(line => line.hasAttribute('stroke-dasharray'))
    // The pairs appear with the data.
    await screen.findByRole('slider', { name: 'Network over time' })
    expect(dashes('Network over time')).toEqual([false, true])
    expect(dashes('Processor temperature over time')).toEqual([true])
    expect(dashes('CPU over time')).toEqual([false])
  })
})
