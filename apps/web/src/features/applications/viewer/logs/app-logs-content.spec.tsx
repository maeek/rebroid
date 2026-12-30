import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { readApplicationLogs } from '@/features/applications/viewer/logs/read-application-logs'
import { AppLogsContent } from './app-logs-content'

vi.mock('@/features/applications/viewer/logs/read-application-logs', () => ({ readApplicationLogs: vi.fn() }))

it('hides manual refresh during live updates and restores it when paused', async () => {
  vi.mocked(readApplicationLogs).mockResolvedValue({
    source: 'orchestrator',
    collectedAt: '2026-01-01T00:00:00Z',
    output: 'Application started'
  })
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <AppLogsContent app={previewApp} />
    </QueryClientProvider>
  )

  expect(await screen.findByText('Application started')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Live' }))
  expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled()

  fireEvent.click(screen.getByRole('button', { name: 'Live' }))
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible()
})

it('confirms a refresh that read the same output, and not one that failed', async () => {
  const log = { source: 'orchestrator' as const, collectedAt: '2026-01-01T00:00:00Z', output: 'Application started' }
  vi.mocked(readApplicationLogs).mockImplementation(async () => ({ ...log }))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AppLogsContent app={previewApp} />
    </QueryClientProvider>
  )
  await screen.findByText('Application started')
  const refresh = screen.getByRole('button', { name: 'Refresh' })
  await waitFor(() => expect(refresh).toBeEnabled())
  fireEvent.click(refresh)
  expect(refresh).toHaveAttribute('aria-busy', 'true')
  expect(await screen.findByText('Updated')).toBeInTheDocument()

  vi.mocked(readApplicationLogs).mockRejectedValue(new Error('offline'))
  fireEvent.click(refresh)
  await waitFor(() => expect(refresh).toBeEnabled())
  expect(screen.queryByText('Updated')).toBeNull()
})
