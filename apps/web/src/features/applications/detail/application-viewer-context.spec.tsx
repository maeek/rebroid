import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { previewApp } from './app-resource-preview-data'
import { ApplicationViewerProvider, useApplicationViewerApp } from './application-viewer-context'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))
vi.mock('@/shared/model/recent-apps/recent-apps', () => ({ rememberRecentApp: vi.fn() }))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const Name = () => <output>{useApplicationViewerApp().app?.status}</output>
const open = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ApplicationViewerProvider
        app={{ ...previewApp, status: 'stopped', lifecycleStage: 'stopped', running: false }}
        currentOwnerUserId='owner'
        initialSettings={defaultOrchestratorUiSettings}
        isAdmin={false}
        permissions={{}}
      >
        <Name />
      </ApplicationViewerProvider>
    </QueryClientProvider>
  )
  await wait(0)
  return client
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(getBff).mockReset().mockResolvedValue({ app: null, state: null })
  vi.mocked(useStreamLive).mockReturnValue(false)
})
afterEach(() => vi.useRealTimers())

it('shows on opening what changed since the server rendered the page', async () => {
  vi.mocked(getBff).mockResolvedValue({
    app: null,
    state: {
      status: { currentStatus: 'error', lifecycleStage: 'error' },
      errors: { failure: null },
      updatedAt: new Date(previewApp.updatedAt.getTime() + 1_000).toISOString()
    }
  })
  await open()
  expect(screen.getByRole('status')).toHaveTextContent('error')
})

it('follows announced changes and then reads the device once a minute', async () => {
  vi.mocked(useStreamLive).mockReturnValue(true)
  const client = await open()
  expect(client.getQueryCache().getAll()[0].meta).toEqual({ topics: ['devices'] })
  vi.mocked(getBff).mockClear()
  await wait(59_999)
  expect(getBff).not.toHaveBeenCalled()
  await wait(1)
  expect(getBff).toHaveBeenCalledOnce()
})
