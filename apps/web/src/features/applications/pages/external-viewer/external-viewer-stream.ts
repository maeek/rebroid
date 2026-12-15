'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath, type ExternalViewerGrant } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { getProtectedDisplaySidecarSurfaceUrl } from '../../viewer/display/display-viewer-url'
import type { ViewerSettings } from '../../viewer/settings/viewer-settings'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { DisplayFrameSize } from '@rebroid/core/android/viewer-stream'

// Untranslated surface names for callers that do not pass a name yet.
const fallbackSurfaceNames: Record<ExternalViewerDisplay, string> = {
  phone: 'Device screen',
  dex: 'DeX desktop',
  second: 'Second display'
}

/** The name of each display in the active language. */
export function useExternalViewerDisplayName() {
  const t = useTranslations('applications.externalViewer')
  return useCallback((display: ExternalViewerDisplay) => t(`displays.${display}`), [t])
}

/** The name of the streamed surface: the phone streams the device screen itself. */
export function useExternalViewerSurfaceName() {
  const t = useTranslations('applications.externalViewer')
  return useCallback(
    (display: ExternalViewerDisplay) => (display === 'phone' ? t('deviceScreen') : t(`displays.${display}`)),
    [t]
  )
}

/** Requests a viewer grant for one display of an attached external device, again after each retry. */
export function useExternalViewerGrant(deviceId: string, attachmentId: string, display: ExternalViewerDisplay) {
  const t = useTranslations('applications.externalViewer')
  const [grant, setGrant] = useState<ExternalViewerGrant>()
  const [grantRevision, setGrantRevision] = useState(0)
  const [generation, setGeneration] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void sendBff<ExternalViewerGrant>(
        `${externalDeviceBffPath}/${encodeURIComponent(deviceId)}`,
        { action: 'viewer', attachmentId, display },
        'POST',
        controller.signal
      )
        .then(value => {
          if (controller.signal.aborted) return
          setGrant(value)
          setGrantRevision(generation)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setGrant(undefined)
          setFailed(true)
        })
    }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [deviceId, attachmentId, display, generation])

  const retry = () => {
    setFailed(false)
    setGeneration(current => current + 1)
  }
  return { grant, grantRevision, failure: failed ? t('grantFailed') : '', retry }
}

/** The viewer surface for a granted external display. */
export const externalViewerSurface = ({
  deviceId,
  attachmentId,
  display,
  grant,
  size,
  settings,
  webrtcEnabled,
  name
}: {
  deviceId: string
  attachmentId: string
  display: ExternalViewerDisplay
  grant: ExternalViewerGrant
  size: DisplayFrameSize
  settings: ViewerSettings
  webrtcEnabled: boolean
  /** The surface name in the active language; see `useExternalViewerSurfaceName`. */
  name?: string
}) => {
  const session = grant.session
  return {
    id: 'main',
    surfaceId: 'main',
    kind: 'main' as const,
    name: name ?? fallbackSurfaceNames[display],
    sessionId: session.id,
    clipboardPrefix: '/external-display' as const,
    displaySize: session.displaySize ?? size,
    popoutUrl: externalDeviceViewerHref(deviceId, attachmentId),
    src: getProtectedDisplaySidecarSurfaceUrl({
      surface: { viewerPath: session.viewerPath, kind: 'main' },
      baseUrl: window.location.origin,
      player: settings.player,
      settings: { ...settings, transport: webrtcEnabled ? settings.transport : 'websocket' },
      soundEnabled: session.audioSupported && settings.soundEnabled,
      pointer: display === 'dex' ? 'mouse' : undefined
    })
  }
}
