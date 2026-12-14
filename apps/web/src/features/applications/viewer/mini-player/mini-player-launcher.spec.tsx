import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { MiniPlayerLauncher } from './mini-player-launcher'

vi.mock('./external-mini-player', () => ({
  ExternalMiniPlayer: ({ deviceId }: { deviceId: string }) => <div data-testid='external-player'>{deviceId}</div>
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    data: { id: 'phone-app', status: { currentStatus: 'running' } },
    error: null
  })
}))
vi.mock('@/features/applications/domain/app-mapper', () => ({
  mapAndroidApplicationToAppDefinition: (app: { id: string }) => ({ id: app.id, status: 'running' })
}))
vi.mock('@/features/applications/viewer/display/display-viewer-embed', () => ({
  DisplayViewerEmbed: () => <div data-testid='hidden-viewer' />
}))

afterEach(() => {
  vi.useRealTimers()
})

it('opens an external device in its own player and closes a pinned viewer first', () => {
  const closePinned = vi.fn()
  render(
    <MiniPlayerLauncher
      pinnedAppId='other-app'
      pin={vi.fn()}
      closePinned={closePinned}
    />
  )
  act(() => {
    expect(requestMiniPlayer({ kind: 'external', id: 'shop-phone' })).toBe(true)
  })
  expect(closePinned).toHaveBeenCalled()
  expect(screen.getByTestId('external-player')).toHaveTextContent('shop-phone')
})

it('closes the external player when another viewer is pinned', () => {
  const props = { pin: vi.fn(), closePinned: vi.fn() }
  const { rerender } = render(
    <MiniPlayerLauncher
      pinnedAppId={undefined}
      {...props}
    />
  )
  act(() => {
    requestMiniPlayer({ kind: 'external', id: 'shop-phone' })
  })
  expect(screen.getByTestId('external-player')).toBeInTheDocument()
  rerender(
    <MiniPlayerLauncher
      pinnedAppId='app-1'
      {...props}
    />
  )
  expect(screen.queryByTestId('external-player')).not.toBeInTheDocument()
})

it('pins a running managed device whatever the screen size', () => {
  vi.useFakeTimers()
  const pin = vi.fn()
  render(
    <MiniPlayerLauncher
      pinnedAppId={undefined}
      pin={pin}
      closePinned={vi.fn()}
    />
  )
  act(() => {
    requestMiniPlayer({ kind: 'managed', id: 'phone-app' })
  })
  expect(screen.getByTestId('hidden-viewer')).toBeInTheDocument()
  act(() => {
    vi.advanceTimersByTime(300)
  })
  expect(pin).toHaveBeenCalledWith('phone-app')
})
