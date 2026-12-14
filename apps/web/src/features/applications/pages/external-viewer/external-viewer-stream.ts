'use client'

import { useEffect, useState } from 'react'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath, type ExternalViewerGrant } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { getProtectedDisplaySidecarSurfaceUrl } from '../../viewer/display/display-viewer-url'
import type { ViewerSettings } from '../../viewer/settings/viewer-settings'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { DisplayFrameSize } from '@rebroid/core/android/viewer-stream'

export const externalViewerDisplayNames: Record<ExternalViewerDisplay, string> = {
  phone: 'Phone screen',
  dex: 'DeX desktop',
  second: 'Second display'
}

/** Requests a viewer grant for one display of an attached external device, again after each retry. */
export function useExternalViewerGrant(deviceId: string, attachmentId: string, display: ExternalViewerDisplay) {
  const [grant, setGrant] = useState<ExternalViewerGrant>()
  const [grantRevision, setGrantRevision] = useState(0)
  const [generation, setGeneration] = useState(0)
  const [failure, setFailure] = useState('')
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
          setFailure('Check the device connection, then try again.')
        })
    }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [deviceId, attachmentId, display, generation])

  const retry = () => {
    setFailure('')
    setGeneration(current => current + 1)
  }
  return { grant, grantRevision, failure, retry }
}

/** The viewer surface for a granted external display. */
export const externalViewerSurface = ({
  deviceId,
  attachmentId,
  display,
  grant,
  size,
  settings,
  webrtcEnabled
}: {
  deviceId: string
  attachmentId: string
  display: ExternalViewerDisplay
  grant: ExternalViewerGrant
  size: DisplayFrameSize
  settings: ViewerSettings
  webrtcEnabled: boolean
}) => {
  const session = grant.session
  return {
    id: 'main',
    surfaceId: 'main',
    kind: 'main' as const,
    name: display === 'phone' ? 'Device screen' : externalViewerDisplayNames[display],
    sessionId: session.id,
    clipboardPrefix: '/external-display' as const,
    displaySize: session.displaySize ?? size,
    popoutUrl: externalDeviceViewerHref(deviceId, attachmentId),
    src: getProtectedDisplaySidecarSurfaceUrl({
      surface: { viewerPath: session.viewerPath, surfaceKind: 'main' },
      baseUrl: window.location.origin,
      player: settings.player,
      settings: { ...settings, transport: webrtcEnabled ? settings.transport : 'websocket' },
      soundEnabled: session.audioSupported && settings.soundEnabled,
      pointer: display === 'dex' ? 'mouse' : undefined
    })
  }
}
