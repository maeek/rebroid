'use client'

import { useContext, useEffect, useState } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { sendBff } from '@/lib/http/bff'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalViewerGrant
} from '@/shared/contracts/external-device'
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViewerHref
} from '@/shared/model/applications/external-device-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { ViewerStreamingSettings } from '../../detail/app-viewer-streaming-settings'
import { createViewerStreamMetrics } from '../../detail/viewer-stream-metrics'
import { DisplayViewerProvider } from '../../viewer/display/display-viewer-shell/display-viewer-context'
import { DisplayViewerShellContent } from '../../viewer/display/display-viewer-shell/display-viewer-shell'
import { getProtectedDisplaySidecarSurfaceUrl } from '../../viewer/display/display-viewer-url'
import { DisplayViewerVisibility } from '../../viewer/display/display-viewer-visibility'
import {
  getViewerFrameClassName,
  getViewerFrameStyle,
  viewerFrameLayoutForSize
} from '../../viewer/player/android-viewer-layout'
import { ViewerPlaceholderScreen } from '../../viewer/player/viewer-placeholder-screen'
import { loadViewerSettings } from '../../viewer/settings/viewer-settings'
import { ExternalViewerControls } from './viewer-controls'
import type { DisplayFrameSize } from '@rebroid/android-application-core/viewer-stream'

export function ExternalViewerPane({
  device,
  attachmentId,
  canUse = false,
  staleLink = false,
  onConnectionTab = false,
  loading = false
}: {
  device?: ExternalDevice
  attachmentId?: string | null
  canUse?: boolean
  staleLink?: boolean
  onConnectionTab?: boolean
  loading?: boolean
}) {
  const visible = useContext(DisplayViewerVisibility)
  const size = device?.connection.displaySize ?? { width: 9, height: 20 }
  const style = getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))
  if (loading || (canUse && attachmentId && !visible))
    return (
      <Skeleton
        className='rounded-overlay'
        style={style}
      />
    )
  if (!device) return null
  if (canUse && attachmentId) {
    return (
      <ExternalLiveScreen
        deviceId={device.id}
        attachmentId={attachmentId}
        size={size}
      />
    )
  }
  let title = 'Live display is private'
  let description = 'Only the authorized device owner can open this screen.'
  if (canUse) {
    title = staleLink ? 'Device connection changed' : externalDeviceStatusLabel[device.connection.state]
    description = staleLink
      ? 'Open Connection to review the current attachment.'
      : 'Connect and verify this device to open its live screen.'
  }
  return (
    <ExternalViewerPlaceholder
      size={size}
      title={title}
      description={description}
      connectionHref={canUse && !onConnectionTab ? externalDeviceHref(device.id, 'connection') : undefined}
    />
  )
}

function ExternalViewerPlaceholder({
  size,
  title,
  description,
  connectionHref,
  retry
}: {
  size: DisplayFrameSize
  title: string
  description: string
  connectionHref?: string
  retry?: () => void
}) {
  return (
    <div
      data-viewer-frame
      className={getViewerFrameClassName()}
      style={getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))}
    >
      <div className='relative min-h-0 flex-1 overflow-hidden rounded-overlay bg-black'>
        <ViewerPlaceholderScreen
          role={retry ? 'alert' : 'status'}
          artwork={<ExternalDeviceArtwork className='size-24' />}
          placeholder={{
            title,
            description,
            Icon: IconPlugConnectedX,
            toneClassName: 'text-foreground-muted',
            showSpinner: false,
            showProgress: false
          }}
          actions={
            (connectionHref || retry) && (
              <div className='flex flex-wrap justify-center gap-2'>
                {retry && (
                  <Button
                    variant='secondary'
                    onClick={retry}
                  >
                    Reconnect viewer
                  </Button>
                )}
                {connectionHref && (
                  <Button
                    variant='outline'
                    asChild
                  >
                    <Link href={connectionHref}>Connection details</Link>
                  </Button>
                )}
              </div>
            )
          }
        />
      </div>
    </div>
  )
}

function ExternalLiveScreen({
  deviceId,
  attachmentId,
  size
}: {
  deviceId: string
  attachmentId: string
  size: DisplayFrameSize
}) {
  const [grant, setGrant] = useState<ExternalViewerGrant>()
  const [grantRevision, setGrantRevision] = useState(0)
  const [generation, setGeneration] = useState(0)
  const [failure, setFailure] = useState('')
  const [settings, setSettings] = useState(() => ({ ...loadViewerSettings(), soundEnabled: false }))
  const [metrics] = useState(createViewerStreamMetrics)
  const { isFeatureEnabled } = useFeatureFlags()
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void sendBff<ExternalViewerGrant>(
        `${externalDeviceBffPath}/${encodeURIComponent(deviceId)}`,
        { action: 'viewer', attachmentId },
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
  }, [deviceId, attachmentId, generation])

  const retry = () => {
    setFailure('')
    setGeneration(current => current + 1)
  }
  if (failure)
    return (
      <ExternalViewerPlaceholder
        size={size}
        title='Viewer unavailable'
        description={failure}
        connectionHref={externalDeviceHref(deviceId, 'connection')}
        retry={retry}
      />
    )
  if (!grant)
    return (
      <Skeleton
        className='rounded-overlay'
        style={getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))}
      />
    )
  const session = grant.session
  const surface = {
    id: 'main',
    surfaceId: 'main',
    kind: 'main' as const,
    name: 'Device screen',
    sessionId: session.id,
    clipboardPrefix: '/external-display' as const,
    displaySize: size,
    popoutUrl: externalDeviceViewerHref(deviceId, attachmentId),
    src: getProtectedDisplaySidecarSurfaceUrl({
      surface: { viewerPath: session.viewerPath, surfaceKind: 'main' },
      baseUrl: window.location.origin,
      player: settings.player,
      settings: {
        ...settings,
        transport: isFeatureEnabled('feature.display-webrtc') ? settings.transport : 'websocket'
      },
      soundEnabled: session.audioSupported && settings.soundEnabled
    })
  }
  return (
    <DisplayViewerProvider
      value={{
        applicationId: deviceId,
        surfaces: [surface],
        surfaceRefreshVersion: grantRevision,
        initialKeyboardCaptureEnabled: settings.keyboardCaptureEnabled,
        canClipboard: grant.canClipboard,
        canCaptureScreenshot: grant.canScreenshot,
        canControl: grant.canControl,
        controlsEnabled: true,
        onSurfacesChanged: retry,
        onStreamMetrics: (id, sample) =>
          metrics.record(id, { sessionId: session.id, runtimeId: attachmentId, metrics: sample })
      }}
    >
      <ExternalViewerControls
        grant={grant}
        deviceId={deviceId}
        attachmentId={attachmentId}
      >
        <DisplayViewerShellContent
          className='h-(--app-viewer-height) !bg-transparent'
          allowVirtualDisplays={false}
          streamingSettings={
            <ViewerStreamingSettings
              running
              runtimeId={attachmentId}
              surfaces={[surface]}
              viewerSettings={settings}
              setViewerSettings={setSettings}
              streamMetrics={metrics}
              audioSupported={session.audioSupported}
            />
          }
        />
      </ExternalViewerControls>
    </DisplayViewerProvider>
  )
}
