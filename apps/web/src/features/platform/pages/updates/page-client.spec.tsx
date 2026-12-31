import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { getBff, sendBff } from '@/lib/http/bff'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { WithQueries } from '@/test/with-queries'
import { UpdatesPageClient } from './page-client'
import { UpdatesPageSkeleton } from './page-skeleton'
import type { ReleaseStatus } from '@/shared/contracts/release-status'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/system/updates'
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/actions', () => ({ updateScheduledTaskAction: vi.fn() }))

const current: ReleaseStatus = {
  currentVersion: 'v1.0.0',
  latest: { version: 'v1.0.0', url: 'https://github.com/maeek/rebroid/releases/tag/v1.0.0', publishedAt: null },
  updateAvailable: false,
  checkedAt: '2026-12-30T04:40:00.000Z',
  failed: false,
  automatic: { taskId: 'task', enabled: true, nextRunAt: '2026-12-31T04:40:00.000Z' }
}
const newer: ReleaseStatus = {
  ...current,
  latest: { version: 'v1.1.0', url: 'https://github.com/maeek/rebroid/releases/tag/v1.1.0', publishedAt: null },
  updateAvailable: true
}

const show = (page: ReactNode) =>
  render(
    <WithQueries>
      <FeatureFlagsProvider manifest={null}>{page}</FeatureFlagsProvider>
      <Toaster />
    </WithQueries>
  )
const showStatus = (status: ReleaseStatus) => {
  vi.mocked(getBff).mockResolvedValue(status)
  return show(<UpdatesPageClient initialStatus={status} />)
}

beforeEach(() => vi.resetAllMocks())

it('checks now and then tells about a newer release', async () => {
  vi.mocked(sendBff).mockResolvedValue(newer)
  showStatus(current)
  expect(screen.getByText('Up to date')).toBeVisible()
  vi.mocked(getBff).mockResolvedValue(newer)
  fireEvent.click(screen.getByRole('button', { name: 'Check now' }))

  expect(await screen.findByText('Rebroid v1.1.0 is available')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', newer.latest?.url)
  expect(screen.getByText('Update available')).toBeVisible()
})

it('turns the automatic checks off', async () => {
  vi.mocked(updateScheduledTaskAction).mockResolvedValue({
    ok: true,
    data: { id: 'task', enabled: false, nextRunAt: null }
  } as Awaited<ReturnType<typeof updateScheduledTaskAction>>)
  showStatus(current)
  const automatic = screen.getByRole('switch', { name: 'Check for new releases' })
  expect(automatic).toBeChecked()
  fireEvent.click(automatic)

  await waitFor(() => expect(automatic).not.toBeChecked())
  expect(updateScheduledTaskAction).toHaveBeenCalledWith({ id: 'task', input: { enabled: false } })
})

it('compares nothing for a build from source, and says when GitHub did not answer', () => {
  showStatus({ ...current, currentVersion: 'dev', failed: true })
  expect(screen.getByText('Built from source')).toBeVisible()
  expect(screen.queryByText('Up to date')).toBeNull()
  expect(screen.getByText(/^The last check got no answer from GitHub/)).toBeVisible()
})

it('says in a notification that a check started here got no answer', async () => {
  vi.mocked(sendBff).mockResolvedValue({ ...current, failed: true })
  showStatus(current)
  vi.mocked(getBff).mockResolvedValue({ ...current, failed: true })
  fireEvent.click(screen.getByRole('button', { name: 'Check now' }))

  expect(await screen.findByTestId('toast-danger')).toHaveTextContent('Could not check for a new release')
  expect(screen.getAllByText(/The last check got no answer from GitHub/).length).toBeGreaterThan(0)
})

it('shows the page while it loads', () => {
  show(<UpdatesPageSkeleton />)
  expect(screen.getByRole('heading', { name: 'Updates' })).toBeVisible()
  expect(screen.queryByRole('switch')).toBeNull()
  expect(getBff).not.toHaveBeenCalled()
})
