import { headers } from 'next/headers'
import {
  defaultViewerSettings,
  isViewerPlayer,
  normalizeViewerSettings
} from '@/features/applications/viewer/settings/viewer-settings'
import type { ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import type { ScrcpySession } from '@/shared/contracts/application'

export type ViewerSearchParams = {
  run?: string
  keyboard?: string
  sound?: string
  player?: string
  transport?: string
  bitrateMbps?: string
  maxFps?: string
  maxSize?: string
  iFrameInterval?: string
  fitToFrame?: string
  controls?: string
  surfaceId?: string
}

export const getBaseUrl = async () => {
  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? 'localhost:3000'
  const protocol = requestHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http'
  return `${protocol}://${host}`
}

const getDisplaySidecarInternalBaseUrl = () =>
  (process.env.DISPLAY_SIDECAR_INTERNAL_BASE_URL || 'http://rebroid-display-sidecar:8000').replace(/\/$/, '')

export const checkDisplaySidecarTarget = async () => {
  try {
    const response = await fetch(`${getDisplaySidecarInternalBaseUrl()}/rebroid/display/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2_000)
    })

    return response.ok || response.status < 500
  } catch {
    return false
  }
}

export const isLikelyRedroidImage = (containerImage: string) => containerImage.toLowerCase().includes('redroid')

const numberParam = (value: string | undefined, fallback: number) => {
  if (!value) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const viewerSettingsFromSearchParams = (searchParams: ViewerSearchParams | undefined): ViewerSettings =>
  normalizeViewerSettings({
    keyboardCaptureEnabled: searchParams?.keyboard === '1',
    soundEnabled: searchParams?.sound === '1',
    player: isViewerPlayer(searchParams?.player) ? searchParams.player : undefined,
    transport: searchParams?.transport === 'websocket' ? 'websocket' : 'webrtc',
    bitrateMbps: numberParam(searchParams?.bitrateMbps, defaultViewerSettings.bitrateMbps),
    maxFps: numberParam(searchParams?.maxFps, defaultViewerSettings.maxFps),
    maxSize: numberParam(searchParams?.maxSize, defaultViewerSettings.maxSize),
    iFrameInterval: numberParam(searchParams?.iFrameInterval, defaultViewerSettings.iFrameInterval),
    fitToFrame: searchParams?.fitToFrame === '1'
  })

/** Why a display that did not connect is unavailable, or null to keep waiting for its session. */
export const describeViewerIssue = ({
  viewerError,
  startupDeadline
}: {
  viewerError: ScrcpySession['viewerError']
  startupDeadline: Date | null
}) => {
  if (viewerError?.code === 'adb_missing') {
    return {
      kind: 'fatal' as const,
      title: 'Display service unavailable',
      description: 'ADB is unavailable in the managed display service.',
      detail: 'Retry after the display service has been repaired.'
    }
  }

  if (startupDeadline && Date.now() < startupDeadline.getTime() && viewerError?.retryable !== false) {
    const secondsRemaining = Math.max(1, Math.ceil((startupDeadline.getTime() - Date.now()) / 1000))
    return {
      kind: 'pending' as const,
      title: 'Starting Android viewer',
      description: 'The app has started, but the Android display is not ready just yet.',
      detail: `Retrying every second for up to ${secondsRemaining} more seconds.`,
      deadlineAt: startupDeadline.toISOString()
    }
  }

  if (viewerError?.code === 'adb_unreachable' || viewerError?.retryable === false) {
    return {
      kind: 'fatal' as const,
      title: 'Viewer could not reach the app',
      description: 'The live Android display could not connect to this app.'
    }
  }

  return null
}
