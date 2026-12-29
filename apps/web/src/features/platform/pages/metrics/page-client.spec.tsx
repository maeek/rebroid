import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { MetricsPageClient } from './page-client'
import { MetricsPageSkeleton } from './page-skeleton'
import type { MetricSettingsState } from '@rebroid/core/contracts/metrics'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/system/metrics'
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const settings: MetricSettingsState = { keepHistory: true, sampleSeconds: 30, retentionDays: 7, hostsBehind: [] }
const wrapper = ({ children }: { children: ReactNode }) => (
  <FeatureFlagsProvider manifest={null}>{children}</FeatureFlagsProvider>
)
const days = () => screen.getByRole('spinbutton', { name: 'Keep for' })
const save = () => screen.getByRole('button', { name: /^Save/ })

beforeEach(() => vi.mocked(sendBff).mockReset())

it('saves how to measure, and says which hosts do not follow yet', async () => {
  vi.mocked(sendBff).mockResolvedValue({
    keepHistory: true,
    sampleSeconds: 60,
    retentionDays: 30,
    hostsBehind: [
      { id: 'a', name: 'Attic', reason: 'away' },
      { id: 'b', name: 'Barn', reason: 'outdated' }
    ]
  })
  render(<MetricsPageClient initialSettings={settings} />, { wrapper })
  expect(screen.queryByText('Some agents still measure as before')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: '60 s' }))
  fireEvent.change(days(), { target: { value: '30' } })
  fireEvent.click(save())

  await waitFor(() =>
    expect(sendBff).toHaveBeenCalledWith(
      '/api/bff/platform/metric-settings',
      { keepHistory: true, sampleSeconds: 60, retentionDays: 30 },
      'PATCH'
    )
  )
  expect(await screen.findByText(/^Attic is not connected/)).toBeVisible()
  expect(screen.getByText(/^Barn has an agent that is too old/)).toBeVisible()
})

it('turns the history off', async () => {
  vi.mocked(sendBff).mockResolvedValue({ ...settings, keepHistory: false })
  render(<MetricsPageClient initialSettings={settings} />, { wrapper })
  fireEvent.click(screen.getByRole('switch', { name: 'Keep history' }))
  fireEvent.click(save())
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Keep history' })).not.toBeChecked())
  expect(vi.mocked(sendBff).mock.calls[0][1]).toEqual({ keepHistory: false, sampleSeconds: 30, retentionDays: 7 })
})

it.each(['', '0', '91', '1.5'])('does not save %j days', value => {
  render(<MetricsPageClient initialSettings={settings} />, { wrapper })
  fireEvent.change(days(), { target: { value } })
  expect(screen.getByText('Enter a whole number from 1 to 90.')).toBeVisible()
  expect(save()).toBeDisabled()
})

it('shows the page while the settings load', () => {
  render(<MetricsPageSkeleton />, { wrapper })
  expect(screen.getByRole('heading', { name: 'Metrics' })).toBeVisible()
  expect(screen.queryByRole('switch')).toBeNull()
})
