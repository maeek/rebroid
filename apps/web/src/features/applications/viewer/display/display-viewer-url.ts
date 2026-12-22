import { defaultViewerSettings, type ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import { pagePath, withQuery } from '@/shared/navigation/path'
import type { ScrcpySession, ViewerStreamRequest } from '@/shared/contracts/application'

type DisplaySession = NonNullable<ScrcpySession['displaySession']>
export type DisplaySurfaceRef = DisplaySession['surface']

const trimTrailingSlash = (value: string) => value.replace(/\/$/, '')

/** The stream a viewer with these settings requests. Session creation pre-warms the same stream. */
export const viewerStreamRequest = (
  settings?: Pick<ViewerSettings, 'bitrateMbps'>,
  soundEnabled?: boolean
): ViewerStreamRequest => ({
  bitrate: Math.round((settings?.bitrateMbps ?? defaultViewerSettings.bitrateMbps) * 1_000_000),
  audio: soundEnabled !== false
})

const toSameOriginPath = (url: URL) => `${url.pathname}${url.search}${url.hash}`

export const getProtectedViewerShellUrl = (
  applicationId: string,
  options?: Partial<ViewerSettings>,
  shell?: { controls?: boolean; surfaceId?: string }
) => {
  const query = new URLSearchParams()
  if (shell?.controls) {
    query.set('controls', '1')
  }
  if (shell?.surfaceId) {
    query.set('surfaceId', shell.surfaceId)
  }
  if (options?.soundEnabled !== undefined) {
    query.set('sound', options.soundEnabled ? '1' : '0')
  }
  if (options?.bitrateMbps !== undefined) {
    query.set('bitrateMbps', String(options.bitrateMbps))
  }
  if (options?.maxFps !== undefined) {
    query.set('maxFps', String(options.maxFps))
  }
  if (options?.maxSize !== undefined) {
    query.set('maxSize', String(options.maxSize))
  }
  if (options?.iFrameInterval !== undefined) {
    query.set('iFrameInterval', String(options.iFrameInterval))
  }
  if (options?.fitToFrame !== undefined) {
    query.set('fitToFrame', options.fitToFrame ? '1' : '0')
  }
  if (options?.player !== undefined) {
    query.set('player', options.player)
  }
  if (options?.transport !== undefined) {
    query.set('transport', options.transport)
  }

  return withQuery(pagePath('/viewer/devices/[id]', { id: applicationId }), query)
}

export const getProtectedDisplaySidecarSurfaceUrl = ({
  surface,
  player,
  baseUrl,
  soundEnabled,
  settings,
  pointer
}: {
  surface: Pick<DisplaySurfaceRef, 'kind' | 'viewerPath'>
  player: string
  baseUrl: string
  soundEnabled?: boolean
  settings?: Pick<
    ViewerSettings,
    'bitrateMbps' | 'fitToFrame' | 'iFrameInterval' | 'maxFps' | 'maxSize' | 'player' | 'transport'
  >
  /** Desktop displays such as Samsung DeX take a real mouse instead of touches. */
  pointer?: 'mouse'
}) => {
  const viewerUrl = new URL(surface.viewerPath, `${trimTrailingSlash(baseUrl)}/`)
  viewerUrl.searchParams.set('surfaceKind', surface.kind)
  viewerUrl.searchParams.set('player', settings?.player ?? player)
  viewerUrl.searchParams.set('transport', settings?.transport ?? 'webrtc')
  const stream = viewerStreamRequest(settings, soundEnabled)
  viewerUrl.searchParams.set('audio', stream.audio ? '1' : '0')
  viewerUrl.searchParams.set('bitrate', String(stream.bitrate))
  viewerUrl.searchParams.set('maxFps', String(settings?.maxFps ?? defaultViewerSettings.maxFps))
  viewerUrl.searchParams.set('maxSize', String(settings?.maxSize ?? defaultViewerSettings.maxSize))
  viewerUrl.searchParams.set('iFrameInterval', String(settings?.iFrameInterval ?? defaultViewerSettings.iFrameInterval))
  if (settings?.fitToFrame !== undefined) {
    viewerUrl.searchParams.set('fitToFrame', settings.fitToFrame ? '1' : '0')
  }
  if (pointer) viewerUrl.searchParams.set('pointer', pointer)

  return toSameOriginPath(viewerUrl)
}
