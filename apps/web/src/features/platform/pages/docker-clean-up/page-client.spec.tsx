import type { ReactNode } from 'react'
import { defaultDockerCleanUpSettings as defaults } from '@rebroid/core/contracts/docker-values'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { DockerCleanUpPageClient } from './page-client'
import type { HostChoice } from '@/shared/ui/host-field'
import type {
  DockerCleanUpItem,
  DockerCleanUpPreview,
  DockerCleanUpRun,
  DockerCleanUpSettings
} from '@rebroid/core/contracts/docker-clean-up'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/docker/clean-up',
  useSearchParams: () => new URLSearchParams()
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

let run: DockerCleanUpRun
let preview: () => Promise<DockerCleanUpPreview>

const open = (settings: DockerCleanUpSettings = defaults, hosts?: HostChoice[]) =>
  render(
    <DockerCleanUpPageClient
      initialSettings={settings}
      hosts={hosts}
    />,
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          {children}
        </QueryClientProvider>
      )
    }
  )
const cleanUp = () => screen.getByRole('button', { name: 'Clean up' })

beforeEach(() => {
  run = idle
  preview = () => Promise.resolve(found)
  vi.mocked(sendBff).mockReset()
  vi.mocked(getBff).mockImplementation((url: string) =>
    url.includes('/run?') ? Promise.resolve(run) : (preview() as Promise<never>)
  )
})

it('keeps the settings when nobody can tell what is unused', async () => {
  preview = () => Promise.reject(new Error('unavailable'))
  open()
  expect(await screen.findByText('Could not check what is unused')).toBeVisible()
  expect(cleanUp()).toBeDisabled()
  preview = () => Promise.resolve(found)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('2, up to 300 MB')).toBeVisible()
})

it('cleans up the chosen agent, which the dialog names', async () => {
  const attic = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
  vi.mocked(sendBff).mockResolvedValue({ ...idle, state: 'running', chosen: 3 })
  open(defaults, [
    { id: 'local', name: 'This machine' },
    { id: attic, name: 'attic' }
  ])
  fireEvent.click(await screen.findByRole('combobox', { name: 'Agent' }))
  const option = await screen.findByRole('option', { name: 'attic' })
  fireEvent.pointerDown(option, { pointerType: 'mouse' })
  fireEvent.click(option)
  await waitFor(() => expect(cleanUp()).toBeEnabled())
  expect(getBff).toHaveBeenLastCalledWith(expect.stringContaining(`/preview?host=${attic}`), expect.anything())
  fireEvent.click(cleanUp())
  expect(await screen.findByText('Clean up Docker on attic?')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Remove 3 items' }))
  await waitFor(() =>
    expect(sendBff).toHaveBeenCalledWith(
      expect.stringContaining(`/run?host=${attic}`),
      expect.objectContaining({ containers: ['old-shop'] }),
      'POST'
    )
  )
})
