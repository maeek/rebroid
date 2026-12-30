import type { ReactNode } from 'react'
import { defaultDockerCleanUpSettings as defaults } from '@rebroid/core/contracts/docker-values'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { DockerCleanUpPageClient } from './page-client'
import { DockerCleanUpPageSkeleton } from './page-skeleton'
import type {
  DockerCleanUpItem,
  DockerCleanUpPreview,
  DockerCleanUpRun,
  DockerCleanUpSettings
} from '@rebroid/core/contracts/docker-clean-up'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/docker/clean-up'
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const mib = 1024 ** 2
const item = (id: string, change: Partial<DockerCleanUpItem> = {}): DockerCleanUpItem => ({
  id,
  name: id,
  since: '2026-11-01T12:00:00.000Z',
  sizeBytes: null,
  ...change
})
const idle: DockerCleanUpRun = {
  state: 'idle',
  chosen: 0,
  removed: { containers: 0, networks: 0, images: 0, volumes: 0, buildCacheBytes: null },
  finishedAt: null
}
const found: DockerCleanUpPreview = {
  containers: [item('old-shop')],
  networks: [],
  images: [
    item('sha256:0123456789abcdef', { name: null, sizeBytes: 200 * mib }),
    item('nginx', { sizeBytes: 100 * mib })
  ],
  volumes: [],
  buildCache: null
}
const nothing: DockerCleanUpPreview = { ...found, containers: [], images: [] }

let run: DockerCleanUpRun
let preview: () => Promise<DockerCleanUpPreview>

const open = (settings: DockerCleanUpSettings = defaults, page?: ReactNode) =>
  render(page ?? <DockerCleanUpPageClient initialSettings={settings} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {children}
      </QueryClientProvider>
    )
  })
const cleanUp = () => screen.getByRole('button', { name: 'Clean up' })

beforeEach(() => {
  run = idle
  preview = () => Promise.resolve(found)
  vi.mocked(sendBff).mockReset()
  vi.mocked(getBff).mockImplementation((url: string) =>
    url.endsWith('/run') ? Promise.resolve(run) : (preview() as Promise<never>)
  )
})

it('lists what is unused and removes only that, after a confirmation', async () => {
  open()
  const unused = screen.getByRole('region', { name: 'Unused now' })
  expect(await within(unused).findByText('2, up to 300 MB')).toBeVisible()
  expect(within(unused).getByText('old-shop')).toBeInTheDocument()
  expect(within(unused).queryByText('Volumes without a name')).not.toBeInTheDocument()

  fireEvent.click(cleanUp())
  const dialog = await screen.findByRole('dialog', { name: 'Clean up Docker?' })
  expect(within(dialog).getByText('1 stopped container, with the data written inside')).toBeVisible()
  expect(within(dialog).queryByText(/network/)).not.toBeInTheDocument()
  expect(sendBff).not.toHaveBeenCalled()

  const running: DockerCleanUpRun = { ...idle, state: 'running', chosen: 3 }
  vi.mocked(sendBff).mockResolvedValue(running)
  run = {
    ...running,
    state: 'finished',
    removed: { ...idle.removed, containers: 1, images: 1 },
    finishedAt: '2026-11-08T12:00:00.000Z'
  }
  preview = () => Promise.resolve(nothing)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 3 items' }))
  expect(await screen.findByRole('progressbar', { name: 'Cleaning up' })).toBeInTheDocument()
  expect(sendBff).toHaveBeenCalledWith(
    '/api/bff/platform/docker-clean-up/run',
    {
      containers: ['old-shop'],
      networks: [],
      images: ['sha256:0123456789abcdef', 'nginx'],
      volumes: [],
      buildCache: false
    },
    'POST'
  )
  expect(await screen.findByText('Nothing to clean up.', undefined, { timeout: 4_000 })).toBeVisible()
  expect(toast).toHaveBeenCalledExactlyOnceWith({
    title: 'Clean-up finished',
    description: expect.stringMatching(/^2 items removed\. 1 item stayed/),
    variant: 'warning'
  })
  expect(within(unused).queryByText('Clean-up finished')).not.toBeInTheDocument()
  expect(cleanUp()).toBeDisabled()
})

it('does not clean up by changes that are not saved', async () => {
  open()
  await waitFor(() => expect(cleanUp()).toBeEnabled())
  fireEvent.click(screen.getByRole('switch', { name: 'Clean up: Volumes without a name' }))
  expect(cleanUp()).toBeDisabled()
  expect(screen.getByText('Save your changes to see what they would remove.')).toBeVisible()

  const saved = { ...defaults, volumes: { include: true } }
  vi.mocked(sendBff).mockResolvedValue(saved)
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
  await waitFor(() => expect(cleanUp()).toBeEnabled())
  expect(sendBff).toHaveBeenCalledWith('/api/bff/platform/docker-clean-up/settings', saved, 'PATCH')
  expect(within(screen.getByRole('region', { name: 'Unused now' })).getByText('Volumes without a name')).toBeVisible()
})

it('refuses an age out of bounds', () => {
  open()
  const days = screen.getByRole('spinbutton', { name: 'Days before a clean-up: Images' })
  fireEvent.change(days, { target: { value: '366' } })
  expect(screen.getByText('Enter a whole number from 0 to 365.')).toBeVisible()
  expect(days).toBeInvalid()
  expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled()
})

it('says nothing of a clean-up from before', async () => {
  run = { ...idle, state: 'finished', chosen: 2, finishedAt: '2026-11-08T12:00:00.000Z' }
  open()
  await waitFor(() => expect(cleanUp()).toBeEnabled())
  expect(toast).not.toHaveBeenCalled()
})

it('keeps the settings when nobody can tell what is unused', async () => {
  preview = () => Promise.reject(new Error('unavailable'))
  open()
  expect(await screen.findByText('Could not look for what is unused')).toBeVisible()
  expect(cleanUp()).toBeDisabled()
  preview = () => Promise.resolve(found)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('2, up to 300 MB')).toBeVisible()
})

it('asks for nothing while the page loads', () => {
  vi.mocked(getBff).mockClear()
  open(defaults, <DockerCleanUpPageSkeleton />)
  expect(screen.getByRole('heading', { name: 'What counts as unused' })).toBeVisible()
  expect(getBff).not.toHaveBeenCalled()
})
