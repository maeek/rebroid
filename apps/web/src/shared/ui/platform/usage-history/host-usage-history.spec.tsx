import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const show = async (data: HostMetrics) => {
  vi.mocked(getBff).mockResolvedValue(data)
  const view = render(
    <HostUsageHistory
      hostId='local'
      range='1h'
      switcher={<button>Range</button>}
    />,
    { wrapper: QueryClientWrapper }
  )
  // The answer reaches the page in the next task.
  await act(() => new Promise(resolve => setTimeout(resolve)))
  return view
}

describe('HostUsageHistory', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows what the host reports, and no graph for the rest', async () => {
    await show(metrics())
    expect(await screen.findByRole('slider', { name: 'Processor temperature over time' })).toBeInTheDocument()
    expect(screen.getByRole('slider', { name: 'CPU over time' })).toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: 'Disk and memory temperature over time' })).toBeNull()
    expect(screen.queryByRole('slider', { name: 'Network over time' })).toBeNull()
    expect(screen.queryByText('GPU')).toBeNull()
    expect(screen.getByText('k10temp Tctl')).toBeInTheDocument()
  })

  it('dashes the second line of a pair, also when the first was never measured', async () => {
    const data = metrics()
    await show(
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
    expect(dashes('Network over time')).toEqual([false, true])
    expect(dashes('Processor temperature over time')).toEqual([true])
    expect(dashes('CPU over time')).toEqual([false])
  })

  it('reads the points with the keyboard', async () => {
    await show(metrics())
    const chart = screen.getByRole('slider', { name: 'CPU over time' })
    await waitFor(() => expect(chart.getAttribute('aria-valuetext')).toContain('CPU 42%'))
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(chart.getAttribute('aria-valuetext')).toContain('CPU 20%')
    expect(screen.getByTestId('history-tooltip')).toHaveTextContent('20%')
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(screen.queryByTestId('history-tooltip')).toBeNull()
  })

  it('asks for a newer agent instead of showing empty graphs', async () => {
    await show(metrics({ state: 'unsupported', now: null, at: [] }))
    expect(await screen.findByText(/too old to report its resources/)).toBeInTheDocument()
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('says where the history of a host is that is away', async () => {
    await show(metrics({ state: 'away', now: null, at: [], retentionDays: null }))
    expect(await screen.findByText(/keeps its own history/)).toBeInTheDocument()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Range' })).toBeNull()
  })

  it('keeps the past while a new measurement is awaited', async () => {
    await show(metrics({ state: 'waiting', now: null }))
    expect(screen.getByRole('slider', { name: 'CPU over time' })).toBeInTheDocument()
    expect(screen.queryByText('42%')).toBeNull()
    expect(screen.queryByText('k10temp Tctl')).toBeNull()
  })

  it('says why the measurements are missing', async () => {
    vi.mocked(getBff).mockRejectedValue(new Error('The server is away.'))
    render(
      <HostUsageHistory
        hostId='local'
        range='7d'
        switcher={null}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(await screen.findByText(/The server is away/, {}, { timeout: 4000 })).toBeInTheDocument()
    expect(getBff).toHaveBeenCalledWith('/api/bff/platform/hosts/local/metrics?range=7d', expect.anything())
  })
})
