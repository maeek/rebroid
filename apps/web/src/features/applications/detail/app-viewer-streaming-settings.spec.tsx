import { useState, type Dispatch, type SetStateAction } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useStreamingDiagnosticSurfaces } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import { defaultViewerSettings, type ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import { AppViewerStreamingSettings } from './app-viewer-streaming-settings'
import { useApplicationViewerApp } from './application-viewer-context'
import { createViewerStreamMetrics, type ViewerStreamSample } from './viewer-stream-metrics'
import type { ObservedStreamIssue } from './viewer-stream-issue'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'
import type { ViewerStreamMetricsV4 } from '@rebroid/core/android/viewer-stream'

vi.mock('./application-viewer-context', () => ({ useApplicationViewerApp: vi.fn() }))
vi.mock('@/features/applications/viewer/display/display-viewer-shell/display-viewer-context', () => ({
  useStreamingDiagnosticSurfaces: vi.fn()
}))
vi.mock('@/shared/model/features/feature-flags-context', () => ({
  useFeatureFlags: () => ({ isFeatureEnabled: () => true })
}))

const renderSettings = (
  streamIssue?: ObservedStreamIssue,
  status = 'running',
  samples: Record<string, ViewerStreamSample> = {},
  surfaces?: DisplayViewerSurface[]
) => {
  const apply = vi.fn<Dispatch<SetStateAction<ViewerSettings>>>()
  const streamMetrics = createViewerStreamMetrics()
  for (const [surfaceId, sample] of Object.entries(samples)) streamMetrics.record(surfaceId, sample)
  vi.mocked(useStreamingDiagnosticSurfaces).mockReturnValue(surfaces)
  vi.mocked(useApplicationViewerApp).mockImplementation(() => {
    const [viewerSettings, setViewerSettings] = useState(defaultViewerSettings)
    return {
      app: { status, containerId: 'runtime' },
      viewerSettings,
      setViewerSettings: next => {
        apply(next)
        setViewerSettings(next)
      }
    } as ReturnType<typeof useApplicationViewerApp>
  })
  render(
    <TooltipProvider>
      <AppViewerStreamingSettings
        streamIssue={streamIssue}
        streamMetrics={streamMetrics}
      />
    </TooltipProvider>
  )
  return { apply, streamMetrics }
}

const openSettings = (streamIssue?: ObservedStreamIssue) => {
  const { apply } = renderSettings(streamIssue)
  fireEvent.click(screen.getByRole('button', { name: 'Streaming settings' }))
  return apply
}

const advance = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

it('applies only the final bitrate across slider and numeric input changes', () => {
  vi.useFakeTimers()
  const apply = openSettings()
  const slider = screen.getByRole('slider', { name: 'Bitrate range' })
  const input = screen.getByRole('spinbutton', { name: 'Bitrate' })

  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(input).toHaveValue(8.5)
  advance(250)
  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(input).toHaveValue(9)
  advance(250)
  fireEvent.change(input, { target: { value: '' } })
  advance(500)
  expect(apply).not.toHaveBeenCalled()

  fireEvent.change(input, { target: { value: '12.5' } })
  expect(slider).toHaveAttribute('aria-valuenow', '12.5')
  advance(399)
  expect(apply).not.toHaveBeenCalled()
  advance(1)
  expect(apply).toHaveBeenCalledOnce()
  expect(screen.getByText(/The 12\.5 Mbps target/)).toBeVisible()
})

const webrtcSample = (patch: Partial<ViewerStreamMetricsV4>): ViewerStreamMetricsV4 => ({
  version: 4,
  transport: 'webrtc',
  renderer: 'webrtc-video',
  roundTripTimeMs: 56,
  effectiveProfile: {
    transport: 'webrtc',
    codec: 'h264',
    maxSize: 0,
    maxFps: 60,
    bitrate: 18_000_000,
    iFrameInterval: 1,
    audio: false
  },
  collectedAt: Date.now(),
  ...patch
})

it('shows a static screen as idle instead of zero frame rate and bitrate', () => {
  const now = Date.now()
  const { streamMetrics } = renderSettings(undefined, 'running', {}, [
    {
      id: 'main',
      surfaceId: 'main',
      sessionId: 'main',
      name: 'Main display',
      kind: 'main',
      src: '/',
      popoutUrl: '/',
      displaySize: { width: 1080, height: 2340 }
    }
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Streaming settings' }))
  expect(screen.queryByRole('combobox', { name: 'Metrics display' })).toBeNull()
  const record = (metrics: ViewerStreamMetricsV4) =>
    act(() => streamMetrics.record('main', { sessionId: 'main', runtimeId: 'runtime', metrics }))

  record(webrtcSample({ sourceFps: 60, presentedFps: 60, wireBitrateMbps: 6.2, collectedAt: now - 2_000 }))
  expect(screen.getByText('Live')).toBeVisible()
  expect(screen.getByText('60')).toBeVisible()

  record(
    webrtcSample({
      sourceFps: 0,
      presentedFps: 0,
      wireBitrateMbps: 0,
      frameAcknowledgement: 'sent',
      collectedAt: now - 1_000
    })
  )
  expect(screen.getByText('Idle', { selector: 'span[aria-live]' })).toBeVisible()
  expect(screen.getByText(/The screen hasn't changed/)).toHaveTextContent(
    'The last frame was confirmed on screen, so zero FPS and bitrate are normal.'
  )
  expect(screen.queryByText('0.0')).toBeNull()
  expect(screen.getByRole('slider', { name: 'Stream history, last 5 minutes' })).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('idle, no new frames')
  )
})
