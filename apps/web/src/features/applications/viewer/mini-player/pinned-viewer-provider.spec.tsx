import { useLayoutEffect, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { usePinnedViewer, type DockedViewer } from './pinned-viewer-context'
import { PinnedViewerProvider } from './pinned-viewer-provider'

vi.mock('@/hooks/use-desktop-viewport', () => ({ useDesktopViewport: vi.fn() }))
vi.mock('@/features/applications/viewer/display/viewer-activity-keepalive', () => ({
  ViewerActivityKeepalive: () => null
}))
vi.mock('@/features/applications/viewer/display/display-viewer-shell/hooks/use-display-viewer-actions', () => ({
  useDisplayViewerActions: () => ({ refreshSurfaces: vi.fn() })
}))
vi.mock('@/server/orchestrator/applications/actions/runtime/viewer-actions', () => ({
  sendApplicationViewerControlAction: vi.fn()
}))

const displaySize = { width: 1080, height: 2340 }
const surface = {
  id: 'main',
  surfaceId: 'main',
  sessionId: 'session-1',
  kind: 'main',
  name: 'Main display',
  src: '/viewer/display?sessionId=session-1&audio=1',
  popoutUrl: '/viewer/devices/app-1',
  displaySize
} as const

const InlineViewer = ({ keyboardCaptureEnabled = false }: { keyboardCaptureEnabled?: boolean }) => {
  const viewer = usePinnedViewer()!
  const { register, unregister } = viewer
  const [registration] = useState(() => Symbol('dock'))
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!dock) return
    register(registration, {
      appId: 'app-1',
      name: 'Android app',
      runtime: 'runtime-1',
      session: { value: { applicationId: 'app-1' } as DockedViewer['session']['value'], requestAt: 1 },
      element: dock,
      surface,
      frameGeneration: 0,
      displaySize,
      canControl: true,
      canClipboard: true,
      isActive: true,
      keyboardCaptureEnabled,
      onDisplaySize: vi.fn(),
      onStreamMetrics: vi.fn(),
      onStreamStatus: vi.fn(),
      onRetry: vi.fn(),
      retrying: false,
      retryError: null
    })
    return () => unregister(registration)
  }, [dock, register, unregister, registration, keyboardCaptureEnabled])
  return (
    <>
      <div
        ref={element => {
          if (!element) return
          element.getBoundingClientRect = () => new DOMRect(30, 60, 240, 520)
          setDock(element)
        }}
      />
      <button
        type='button'
        onClick={() => viewer.minimize('app-1')}
      >
        Minimize player
      </button>
      <button
        type='button'
        onClick={() => viewer.restore('app-1')}
      >
        Return to app viewer
      </button>
      <label>
        Search <input />
      </label>
    </>
  )
}

const Console = ({ route = 'viewer', captures = false }: { route?: 'viewer' | 'overview'; captures?: boolean }) => (
  <TooltipProvider>
    <PinnedViewerProvider>
      {route === 'viewer' ? <InlineViewer keyboardCaptureEnabled={captures} /> : <h1>Overview</h1>}
    </PinnedViewerProvider>
  </TooltipProvider>
)

it('minimizes with i outside text fields only when keyboard capture is off', () => {
  vi.mocked(useDesktopViewport).mockReturnValue(true)
  const view = render(<Console captures />)
  const iframe = screen.getByTitle('display viewer')
  fireEvent.keyDown(window, { key: 'i' })
  expect(iframe).not.toHaveAttribute('data-viewer-compact')

  view.rerender(<Console />)
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search' }), { key: 'i' })
  expect(iframe).not.toHaveAttribute('data-viewer-compact')
  fireEvent.keyDown(window, { key: 'i' })
  expect(iframe).toHaveAttribute('data-viewer-compact')
})
