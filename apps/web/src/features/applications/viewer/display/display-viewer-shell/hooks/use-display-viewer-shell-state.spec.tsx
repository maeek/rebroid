import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useDisplayViewerShellState } from './use-display-viewer-shell-state'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'

vi.mock('./use-display-viewer-actions', () => ({ useDisplayViewerActions: () => ({ refreshSurfaces: vi.fn() }) }))
vi.mock('./use-fullscreen-state', () => ({
  useFullscreenState: () => ({ fullscreen: false, fullscreenElement: null })
}))

const displaySize = { width: 1080, height: 2340 }

it.each(['webrtc', 'websocket'] as const)(
  'records presentation only for the current main display over %s',
  transport => {
    const onFirstFrame = vi.fn()
    const surfaces = [
      { id: 'main', sessionId: 'current', kind: 'main', displaySize },
      { id: 'virtual', sessionId: 'virtual-session', kind: 'virtual', displaySize }
    ] as DisplayViewerSurface[]
    const { result } = renderHook(() =>
      useDisplayViewerShellState({
        applicationId: 'app',
        surfaces,
        initialKeyboardCaptureEnabled: false,
        onFirstFrame
      })
    )
    const ready = {
      code: 'session-ready',
      severity: 'info',
      blocking: false,
      message: 'Showing video',
      transport,
      startup: { connectAt: 1_000, presentedAt: 1_150 }
    } as const
    act(() => result.current.setSurfaceStreamStatus('main', { ...ready, sessionId: 'retired' }))
    act(() => result.current.setSurfaceStreamStatus('virtual', { ...ready, sessionId: 'virtual-session' }))
    expect(onFirstFrame).not.toHaveBeenCalled()
    act(() => result.current.setSurfaceStreamStatus('main', { ...ready, sessionId: 'current' }))
    expect(onFirstFrame).toHaveBeenCalledTimes(1)
    expect(onFirstFrame).toHaveBeenCalledWith(ready.startup)
  }
)
