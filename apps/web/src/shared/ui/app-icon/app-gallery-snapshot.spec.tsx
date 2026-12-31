import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getRevalidatedBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { AppGalleryCard } from './app-gallery-card'
import type { AppGalleryCardData } from './app-gallery-tile'

vi.mock('@/lib/http/bff', () => ({ getRevalidatedBff: vi.fn() }))
vi.mock('@/hooks/use-open-app-as-me', () => ({
  useOpenAppAsMe: () => ({ isCloning: false, openAppAsMe: vi.fn() })
}))

const app: AppGalleryCardData = { id: 'app-id', name: 'Test app', status: 'running', canViewSnapshot: true }
const firstSnapshot = { dataUrl: 'data:image/webp;base64,AA==', capturedAt: '2026-11-13T10:00:00Z' }
const secondSnapshot = { dataUrl: 'data:image/webp;base64,BB==', capturedAt: '2026-11-13T10:01:00Z' }
const label = 'Latest screenshot of Test app'

const gallery = (client: QueryClient, current: AppGalleryCardData) => (
  <QueryClientProvider client={client}>
    <ul>
      <AppGalleryCard app={current} />
    </ul>
  </QueryClientProvider>
)

describe('app gallery snapshot', () => {
  it('refreshes every minute and clears the previous image when access is denied', async () => {
    vi.useFakeTimers()
    vi.mocked(getRevalidatedBff)
      .mockResolvedValueOnce(firstSnapshot)
      .mockResolvedValueOnce(secondSnapshot)
      .mockRejectedValueOnce(new ActionResultError({ code: 'forbidden', message: 'Forbidden', requestId: 'test' }))
    const client = new QueryClient()
    const view = render(gallery(client, app))
    try {
      fireEvent.focus(screen.getByRole('link', { name: 'Open Test app' }))
      await act(() => vi.advanceTimersByTimeAsync(400))
      expect(screen.getByAltText(label)).toHaveAttribute('src', firstSnapshot.dataUrl)
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(screen.getByAltText(label)).toHaveAttribute('src', secondSnapshot.dataUrl)
      expect(screen.queryByText(/Captured/)).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(screen.queryByAltText(label)).toBeNull()
      expect(screen.getByText('Preview unavailable')).toBeVisible()
      expect(getRevalidatedBff).toHaveBeenCalledTimes(3)
    } finally {
      view.unmount()
    }
  })
})
