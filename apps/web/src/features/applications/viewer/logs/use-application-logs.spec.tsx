import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { readApplicationLogs } from '@/features/applications/viewer/logs/read-application-logs'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { useApplicationLogs } from './use-application-logs'

vi.mock('@/features/applications/viewer/logs/read-application-logs', () => ({ readApplicationLogs: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
const clients: QueryClient[] = []
const createWrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clients.push(client)
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}
const runningApp = { ...previewApp, running: true, status: 'running' as const, containerId: 'container' }
const advance = async (milliseconds = 10) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readApplicationLogs).mockImplementation((_id, source) =>
    Promise.resolve({
      source,
      collectedAt: '2026-01-01',
      output: `${source} output`
    })
  )
})
afterEach(() => {
  clients.splice(0).forEach(client => client.clear())
})
describe('automatic diagnostic logs', () => {
  it('stops live polling after a read fails', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useApplicationLogs({ app: runningApp }), { wrapper: createWrapper() })
    await advance()
    const message = 'Could not read the application logs.'
    vi.mocked(readApplicationLogs).mockRejectedValueOnce(
      new ActionResultError({ message, code: 'conflict', status: 409, requestId: 'logs-ref' })
    )
    act(() => result.current.setIsLive(true))
    await advance()
    expect(result.current.isLive).toBe(false)
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Could not load logs',
        detail: message,
        requestId: 'logs-ref',
        variant: 'danger'
      })
    )
    expect(readApplicationLogs).toHaveBeenCalledTimes(2)
    await advance(9000)
    expect(readApplicationLogs).toHaveBeenCalledTimes(2)
  })
})
