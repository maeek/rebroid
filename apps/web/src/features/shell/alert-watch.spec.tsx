import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { resetNotificationInbox, useNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { AlertWatch } from './alert-watch'
import type { Alert } from '@/shared/contracts/alerts'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const alert = (id: string, startedAt: string): Alert => ({
  id,
  kind: 'container.failed',
  hostId: 'local',
  hostName: null,
  target: id,
  targetId: `${id}-id`,
  reason: 'restarting',
  value: null,
  limit: null,
  minutes: null,
  startedAt,
  endedAt: null
})
const old = alert('db', '2026-12-29T10:00:00.000Z')
const fresh = alert('proxy', '2026-12-29T11:00:00.000Z')

const Inbox = () => (
  <ul>
    {useNotificationInbox().items.map(({ id, title, href }) => (
      <li key={id}>{`${title} ${href}`}</li>
    ))}
  </ul>
)

const open = async (alerts: Alert[]) => {
  vi.mocked(getBff).mockResolvedValue({ open: alerts })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <AlertWatch />
      <Inbox />
    </QueryClientProvider>
  )
  await waitFor(() => expect(client.isFetching()).toBe(0))
  const change = async (next: Alert[]) => {
    vi.mocked(getBff).mockResolvedValue({ open: next })
    await act(() => client.invalidateQueries())
  }
  return { ...view, change }
}
const notices = () => screen.queryAllByRole('listitem').map(item => item.textContent)

beforeEach(() => {
  window.sessionStorage.clear()
  resetNotificationInbox()
})

it('lists what is already wrong in the bell, and shows a toast for what begins later', async () => {
  const { change } = await open([old])
  await waitFor(() => expect(notices()).toEqual(['db keeps restarting /admin/docker/containers/local/db-id']))
  expect(toast).not.toHaveBeenCalled()

  await change([fresh, old])
  await waitFor(() => expect(notices()).toHaveLength(2))
  expect(notices()[0]).toContain('proxy')
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'proxy keeps restarting', record: false })
  )
  vi.mocked(toast).mock.calls[0]![0].action!.onClick()
  expect(push).toHaveBeenCalledWith('/admin/docker/containers/local/proxy-id')
})

it('does not tell of the same alert again after a reload', async () => {
  const { unmount } = await open([old])
  await waitFor(() => expect(notices()).toHaveLength(1))
  unmount()
  await open([old])
  await act(() => Promise.resolve())
  expect(notices()).toHaveLength(1)
  expect(toast).not.toHaveBeenCalled()
})

it('sums up many that begin at once in one toast', async () => {
  const { change } = await open([])
  await change(['a', 'b', 'c'].map(id => alert(id, fresh.startedAt)))
  await waitFor(() => expect(notices()).toHaveLength(3))
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: '3 new alerts' }))
})
