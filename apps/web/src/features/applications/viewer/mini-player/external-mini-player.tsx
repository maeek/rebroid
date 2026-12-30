'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { externalDeviceBffPath, type ExternalDevice, ExternalViewerGrant } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  useExternalViewerDesktopMode,
  useExternalViewerDisplay
} from '../../pages/external-viewer/external-viewer-display'
import {
  externalViewerSurface,
  useExternalViewerGrant,
  useExternalViewerSurfaceName
} from '../../pages/external-viewer/external-viewer-stream'
import { DisplayViewerFrame } from '../display/display-viewer-frame'
import { ViewerStreamOverlay } from '../display/display-viewer-shell/surface/viewer-stream-overlay'
import { loadViewerSettings } from '../settings/viewer-settings'
import { DesktopMiniPlayer } from './desktop-mini-player'
import { MiniPlayerControls } from './mini-player-toolbar'
import type { ApplicationViewerControlCommand } from '@/shared/contracts/application'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { DisplayFrameSize, ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

type ExternalInventory = { devices: ExternalDevice[] }

/**
 * Shows an external device's live screen in a floating player, for pages with no viewer of their own such as the
 * workflow editor. It waits for the device to be ready, since a run may connect it first, and closes on its own when
 * the device never gets ready or the stream cannot be opened.
 */
export function ExternalMiniPlayer({
  deviceId,
  until,
  onClose
}: {
  deviceId: string
  until: number
  onClose: () => void
}) {
  const inventory = useQuery({
    queryKey: ['mini-player-external', deviceId],
    queryFn: ({ signal }) => getBff<ExternalInventory>(externalDeviceBffPath, signal),
    // A failed read closes the player, so nothing is read any more once the screen can open.
    enabled: query => !readyAttachment(query.state.data, deviceId),
    ...useLiveQueryOptions(['devices'], 2_000),
    retry: false,
    gcTime: 0
  })
  const device = inventory.data?.devices.find(item => item.id === deviceId)
  const attachmentId = readyAttachment(inventory.data, deviceId)

  useEffect(() => {
    if (inventory.error || (inventory.data && !device)) onClose()
  }, [inventory.error, inventory.data, device, onClose])
  useEffect(() => {
    if (attachmentId) return
    const timer = window.setTimeout(onClose, Math.max(0, until - Date.now()))
    return () => window.clearTimeout(timer)
  }, [attachmentId, until, onClose])

  if (!device || !attachmentId) return null
  return (
    <ExternalMiniStream
      key={attachmentId}
      device={device}
      attachmentId={attachmentId}
      onClose={onClose}
    />
  )
}

const readyAttachment = (inventory: ExternalInventory | undefined, deviceId: string) => {
  const connection = inventory?.devices.find(item => item.id === deviceId)?.connection
  return connection?.state === 'ready' ? connection.attachmentId : null
}

function ExternalMiniStream({
  device,
  attachmentId,
  onClose
}: {
  device: ExternalDevice
  attachmentId: string
  onClose: () => void
}) {
  const t = useTranslations('viewer.miniPlayer')
  const { display: chosen } = useExternalViewerDisplay(device.id, device.connection)
  // A DeX-capable device with no saved choice shows its own screen here; the viewer page offers the choice.
  const display: ExternalViewerDisplay = chosen ?? 'phone'
  const { desktopMode } = useExternalViewerDesktopMode(device.id, display, device.connection)
  const phoneSize = device.connection.displaySize ?? { width: 9, height: 20 }
  const size = display === 'phone' ? phoneSize : { width: 16, height: 9 }
  const { grant, failure } = useExternalViewerGrant(device.id, attachmentId, display, desktopMode)
  const surfaceName = useExternalViewerSurfaceName()
  const [settings] = useState(() => ({ ...loadViewerSettings(), soundEnabled: false }))
  const { isFeatureEnabled } = useFeatureFlags()
  const [expanded, setExpanded] = useState(false)
  const [stream, setStream] = useState<{ size?: DisplayFrameSize; status?: ViewerStreamStatus }>({})

  useEffect(() => {
    if (failure) onClose()
  }, [failure, onClose])

  if (!grant) return null
  const surface = externalViewerSurface({
    deviceId: device.id,
    attachmentId,
    display,
    grant,
    size,
    settings,
    webrtcEnabled: isFeatureEnabled('feature.display-webrtc'),
    name: surfaceName(display)
  })
  const shown = stream.size ?? surface.displaySize
  const viewerHref = externalDeviceViewerHref(device.id, attachmentId)
  return (
    <DesktopMiniPlayer
      name={device.name}
      expanded={expanded}
      canExpand={grant.canControl}
      aspectRatio={shown.width / shown.height}
      viewerHref={viewerHref}
      onOpenViewer={onClose}
      onClose={onClose}
      onExpandedChange={setExpanded}
      expandedToolbar={
        grant.canControl ? (
          <ExternalMiniControls
            grant={grant}
            disabled={stream.status?.code !== 'session-ready'}
          />
        ) : undefined
      }
    >
      <div
        className='h-full w-full'
        inert={Boolean(stream.status?.blocking)}
      >
        <DisplayViewerFrame
          deviceId={device.id}
          key={surface.src}
          src={surface.src}
          compact={!expanded}
          isActive={false}
          keyboardCaptureEnabled={false}
          onStreamStatus={status => setStream(current => ({ ...current, status }))}
          onDisplaySize={next => setStream(current => ({ ...current, size: next }))}
        />
      </div>
      <ViewerStreamOverlay
        status={stream.status}
        retryAction={{ label: t('openViewer'), href: viewerHref }}
      />
    </DesktopMiniPlayer>
  )
}

/** Sends Android controls to the external device through its viewer session, one at a time. */
function ExternalMiniControls({ grant, disabled }: { grant: ExternalViewerGrant; disabled: boolean }) {
  const t = useTranslations('viewer.miniPlayer')
  const [pending, setPending] = useState<ApplicationViewerControlCommand>()
  const lifetime = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [grant.session.id])

  const sendControl = (command: ApplicationViewerControlCommand) => {
    const signal = lifetime.current?.signal
    if (disabled || pending || !signal || signal.aborted) return
    setPending(command)
    void fetch(`/external-display/rebroid/display/public/sessions/${encodeURIComponent(grant.session.id)}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])
    })
      .then(response => {
        if (!response.ok) throw new Error()
      })
      .catch(() => {
        if (signal.aborted) return
        toast({
          title: t('actionFailed'),
          description: t('actionFailedDescription'),
          variant: 'danger'
        })
      })
      .finally(() => {
        if (!signal.aborted) setPending(undefined)
      })
  }

  return (
    <MiniPlayerControls
      commandDisabled={() => disabled || pending !== undefined}
      isCommandPending={command => command === pending}
      sendControl={sendControl}
    />
  )
}
