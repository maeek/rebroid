// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { recordNotification, resetNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { renderWithLocale } from '@/test/i18n'
import { NotificationBell } from '../components/navigation-controls/notification-bell'
import { navigationPopupPositions } from '../components/navigation-controls/popup-position'
import { NotificationPanel } from './center-panel'
import { closeCenterPanel } from './center-panel-state'
import { job } from './testing/job'
import type { Job, JobDetails, Jobs } from '@/shared/contracts/jobs'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

let client: QueryClient
let answers: { jobs: Jobs | Error; before?: Jobs; details?: Partial<JobDetails> }

const running = job({
  id: 'pull',
  kind: 'image_pull',
  state: 'running',
  subject: 'postgres:17',
  done: 3,
  total: 12,
  latest: 'Downloading.',
  endedAt: null
})
const failed = job({
  id: 'clean',
  kind: 'docker_clean_up',
  state: 'failed',
  hostId: 'nas',
  hostName: 'NAS',
  error: 'The engine did not answer.',
  startedBy: { id: 'ada', name: 'Ada' }
})
const checked = job({ id: 'check', state: 'partly', facts: { checked: 9, available: 2, failed: 1 } })

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.localStorage.setItem('rebroid.jobs-seen-at', '1')
  resetNotificationInbox()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('80rem'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
  answers = { jobs: { running: [running], ended: [failed, checked], hasMore: false } }
  vi.mocked(getBff).mockImplementation(async (url: string) => {
    if (url.includes('before=')) return answers.before
    if (url !== '/api/bff/jobs') {
      const known: Job[] = [running, failed, checked]
      const found = known.find(({ id }) => url.endsWith(id))
      return { ...found, lines: [], linesLeftOut: 0, ...answers.details }
    }
    if (answers.jobs instanceof Error) throw answers.jobs
    return answers.jobs
  })
})
afterEach(() => {
  closeCenterPanel()
  vi.unstubAllGlobals()
})

const Bell = ({ withJobs = true }: { withJobs?: boolean }) => (
  <QueryClientProvider client={client}>
    <HostColorsProvider
      colors={{ local: 'teal', nas: 'blue' }}
      openable={['nas']}
    >
      <NotificationBell
        withJobs={withJobs}
        popupPosition={navigationPopupPositions.beside}
      />
      <NotificationPanel withJobs={withJobs} />
    </HostColorsProvider>
  </QueryClientProvider>
)
const openBell = async (name: RegExp | string = /^Notifications/) => {
  fireEvent.click(await screen.findByRole('button', { name }))
  return screen.findByRole('dialog')
}
const entry = (name: RegExp) => screen.findByRole('button', { name })

it('shows what runs, then what ended, and counts trouble as new until the bell closes', async () => {
  render(<Bell />)
  const popup = await openBell('Notifications, 2 unread')
  expect(within(popup).getByText('1 running')).toBeTruthy()
  expect(within(popup).getByText('postgres:17')).toBeTruthy()
  expect(within(popup).getByRole('progressbar', { name: 'Image pull' })).toHaveAttribute('aria-valuenow', '25')
  expect(within(popup).getByText('2 updates available, 1 could not be checked')).toBeTruthy()
  expect(within(popup).getByText('The engine did not answer.')).toBeTruthy()
  expect(within(popup).getByTitle('NAS')).toBeTruthy()

  fireEvent.keyDown(popup, { key: 'Escape' })
  expect(await screen.findByRole('button', { name: 'Notifications' })).toBeTruthy()
})

it('opens a job with its output, and goes back to where the person was', async () => {
  answers.details = {
    linesLeftOut: 4,
    lines: [{ at: '2026-12-29T10:00:30.000Z', level: 'warning', text: 'Kept image old:1: a container uses it' }]
  }
  render(<Bell />)
  await openBell()
  fireEvent.click(await entry(/Docker clean-up/))

  expect(await screen.findByText('Kept image old:1: a container uses it')).toBeTruthy()
  expect(screen.getByText('4 earlier lines left out')).toBeTruthy()
  expect(screen.getByText('Ada')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', '/admin/docker/clean-up')
  expect(screen.getByRole('link', { name: 'Find in audit log' })).toHaveAttribute(
    'href',
    '/admin/security/audit-log?actor=ada&action=docker.clean_up&from=2026-12-29&to=2026-12-29'
  )
  const back = screen.getByRole('button', { name: 'All notifications' })
  expect(back).toHaveFocus()
  fireEvent.click(back)
  const row = await entry(/Docker clean-up/)
  await waitFor(() => expect(row).toHaveFocus())
})

it('links the agent of a job in its details only, and closes when the link is followed', async () => {
  render(<Bell />)
  const popup = await openBell()
  expect(within(popup).getByTitle('NAS')).toBeTruthy()
  expect(within(popup).queryByRole('link', { name: 'NAS' })).toBeNull()
  fireEvent.click(await entry(/Docker clean-up/))
  const link = await screen.findByRole('link', { name: 'NAS' })
  expect(link).toHaveAttribute('href', '/admin/hosts/nas')
  fireEvent.click(link)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('opens a notice with the reference of what failed', async () => {
  recordNotification({ title: 'Could not save', description: 'No answer.', tone: 'danger', requestId: 'req-7' })
  render(<Bell />)
  await openBell()
  fireEvent.click(await entry(/Could not save/))
  expect(await screen.findByText('req-7')).toBeTruthy()
  expect(screen.getByText(window.location.pathname)).toBeTruthy()
})

it('says that the jobs could not be read, and still shows the notices', async () => {
  answers.jobs = new Error('down')
  recordNotification({ title: 'Something else', tone: 'info' })
  render(<Bell />)
  await openBell()
  expect(await screen.findByText('Background jobs could not be read.')).toBeTruthy()
  expect(screen.getByText('Something else')).toBeTruthy()
  expect(screen.queryByText("You're all caught up")).toBeNull()
})

it('goes on beside the page, where it finds and filters', async () => {
  answers.jobs = { running: [], ended: [failed, checked], hasMore: true }
  answers.before = {
    running: [],
    ended: [job({ id: 'old', kind: 'backup', endedAt: '2026-12-01T10:00:00Z' })],
    hasMore: false
  }
  render(<Bell />)
  await openBell()
  fireEvent.click(await entry(/Docker clean-up/))
  fireEvent.click(screen.getByRole('button', { name: 'Open beside the page' }))

  const panel = await screen.findByRole('complementary', { name: 'Notifications' })
  expect(document.documentElement.dataset.gridDetails).toBe('')
  // It shows the entry that was open.
  expect(await within(panel).findByRole('heading', { name: 'Docker clean-up' })).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'All notifications' }))

  fireEvent.click(within(panel).getByRole('button', { name: 'Show earlier jobs' }))
  expect(await within(panel).findByRole('button', { name: /Backup/ })).toBeTruthy()
  expect(within(panel).queryByRole('button', { name: 'Show earlier jobs' })).toBeNull()

  fireEvent.click(within(panel).getByRole('radio', { name: 'Problems' }))
  expect(within(panel).queryByRole('button', { name: /Backup/ })).toBeNull()
  fireEvent.change(within(panel).getByRole('searchbox'), { target: { value: 'nothing like it' } })
  expect(within(panel).getByText('Nothing matches.')).toBeTruthy()

  fireEvent.keyDown(panel, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull())
  expect(document.documentElement.dataset.gridDetails).toBeUndefined()
})

it('asks for no jobs for an account that is no administrator', async () => {
  render(<Bell withJobs={false} />)
  await openBell('Notifications')
  expect(await screen.findByText("You're all caught up")).toBeTruthy()
  expect(getBff).not.toHaveBeenCalled()
})

it('speaks Polish', async () => {
  renderWithLocale(<Bell />, 'pl')
  await openBell('Powiadomienia, 2 nieprzeczytane')
  expect(await screen.findByText('2 dostępne aktualizacje, 1 nie udało się sprawdzić')).toBeTruthy()
})
