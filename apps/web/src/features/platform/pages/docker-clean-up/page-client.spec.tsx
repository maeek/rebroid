import type { ReactNode } from 'react'
import { defaultDockerCleanUpSettings as defaults } from '@rebroid/core/contracts/docker-values'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { DockerCleanUpPageClient } from './page-client'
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

it('keeps the settings when nobody can tell what is unused', async () => {
  preview = () => Promise.reject(new Error('unavailable'))
  open()
  expect(await screen.findByText('Could not look for what is unused')).toBeVisible()
  expect(cleanUp()).toBeDisabled()
  preview = () => Promise.resolve(found)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('2, up to 300 MB')).toBeVisible()
})
