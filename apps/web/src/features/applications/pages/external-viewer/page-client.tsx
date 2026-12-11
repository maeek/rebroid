'use client'

import { useContext, useEffect, useState, type ReactNode } from 'react'
import {
  IconDeviceDesktop,
  IconDeviceMobile,
  IconLayoutBoard,
  IconPlugConnectedX,
  type Icon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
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
import { setExternalViewerDisplay, useExternalViewerDisplay } from './external-viewer-display'
import { ExternalViewerControls } from './viewer-controls'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { DisplayFrameSize } from '@rebroid/core/android/viewer-stream'

export function ExternalViewerPane({
  device,
  attachmentId,
  canUse = false,
  canConnect = false,
  staleLink = false,
  onConnectionTab = false,
  loading = false
}: {
  device?: ExternalDevice
  attachmentId?: string | null
  canUse?: boolean
  /** The external devices feature is on, so this pane may start a connection itself. */
  canConnect?: boolean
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
        capabilities={device.connection}
        size={size}
      />
    )
  }
  const { state } = device.connection
  if (canUse && canConnect && !staleLink && !onConnectionTab && (state === 'disconnected' || state === 'offline'))
    return (
      <ExternalConnectPlaceholder
        device={device}
        size={size}
      />
    )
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

// Starts a connection from the screen pane. A remembered device that verifies at once shows its
// screen here; anything else (a code, Android approval, an unreachable device) continues on Connection.
function ExternalConnectPlaceholder({ device, size }: { device: ExternalDevice; size: DisplayFrameSize }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const connectionHref = externalDeviceHref(device.id, 'connection')
  const connect = async () => {
    setPending(true)
    setError(undefined)
    try {
      const changed = await sendBff<ExternalDevice>(`${externalDeviceBffPath}/${encodeURIComponent(device.id)}`, {
        action: 'connect'
      })
      if (changed.connection.state === 'ready') router.refresh()
      else router.push(connectionHref)
    } catch (cause) {
      setError(
        cause instanceof ActionResultError
          ? cause.failure.message
          : getDisplayErrorMessage(cause, 'Try again when the device service is available.')
      )
      setPending(false)
    }
  }
  return (
    <ExternalViewerPlaceholder
      size={size}
      title={error ? 'Could not connect' : externalDeviceStatusLabel[device.connection.state]}
      description={error ?? `Connect ${device.name} to open its live screen.`}
      alert={Boolean(error)}
      choices={
        <div className='flex flex-wrap justify-center gap-2'>
          <MutationButton
            pending={pending}
            pendingLabel='Connecting…'
            onClick={() => void connect()}
          >
            Connect
          </MutationButton>
          <Button
            variant='outline'
            asChild
          >
            <Link href={connectionHref}>Connection details</Link>
          </Button>
        </div>
      }
    />
  )
}

function ExternalViewerPlaceholder({
  size,
  title,
  description,
  connectionHref,
  retry,
  alert = Boolean(retry),
  Icon = IconPlugConnectedX,
  choices
}: {
  size: DisplayFrameSize
  title: string
  description: string
  connectionHref?: string
  retry?: () => void
  alert?: boolean
  Icon?: Icon
  choices?: ReactNode
}) {
  return (
    <div
      data-viewer-frame
      className={getViewerFrameClassName()}
      style={getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))}
    >
      <div className='relative min-h-0 flex-1 overflow-hidden rounded-overlay bg-black'>
        <ViewerPlaceholderScreen
          role={alert ? 'alert' : 'status'}
          artwork={<ExternalDeviceArtwork className='size-24' />}
          placeholder={{
            title,
            description,
            Icon,
            toneClassName: 'text-foreground-muted',
            showSpinner: false,
            showProgress: false
          }}
          actions={
            choices ??
            ((connectionHref || retry) && (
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
            ))
          }
        />
      </div>
    </div>
  )
}

function ExternalLiveScreen({
  deviceId,
  attachmentId,
  capabilities,
  size
}: {
  deviceId: string
  attachmentId: string
  capabilities: Pick<ExternalDevice['connection'], 'desktopMode' | 'virtualDisplays'>
  size: DisplayFrameSize
}) {
  const { display, choices } = useExternalViewerDisplay(deviceId, capabilities)
  const choose = (next: ExternalViewerDisplay) => setExternalViewerDisplay(deviceId, next)
  // Nothing streams until a DeX-capable device has a chosen display.
  if (!display)
    return (
      <ExternalViewerPlaceholder
        size={size}
        Icon={IconDeviceDesktop}
        title='Choose a display'
        description='This phone can run Samsung DeX on a separate desktop. Only the display you choose is streamed.'
        choices={
          <div className='flex flex-wrap justify-center gap-2'>
            <Button
              variant='secondary'
              onClick={() => choose('dex')}
            >
              DeX desktop
            </Button>
            <Button
              variant='outline'
              onClick={() => choose('phone')}
            >
              Phone screen
            </Button>
          </div>
        }
      />
    )
  return (
    <ExternalLiveStream
      key={display}
      deviceId={deviceId}
      attachmentId={attachmentId}
      display={display}
      phoneSize={size}
      displaySwitch={
        choices.length > 1 ? (
          <ExternalDisplaySwitch
            display={display}
            choices={choices}
            onChoose={choose}
          />
        ) : undefined
      }
      displayChoice={
        choices.length > 1 ? (
          <FormField
            label='Display'
            description='Switching restarts the stream.'
            layout='vertical'
            className='mb-6'
          >
            <Select
              value={display}
              onValueChange={value => {
                const next = choices.find(choice => choice === value)
                if (next) choose(next)
              }}
            >
              <SelectTrigger className='w-full'>
                <SelectValue>{externalViewerDisplayNames[display]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {choices.map(value => (
                  <SelectItem
                    key={value}
                    value={value}
                  >
                    {externalViewerDisplayNames[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : undefined
      }
    />
  )
}

const externalViewerDisplayIcons: Record<ExternalViewerDisplay, Icon> = {
  phone: IconDeviceMobile,
  dex: IconDeviceDesktop,
  second: IconLayoutBoard
}

/** Switches the live screen between a device's displays, above the stream. */
function ExternalDisplaySwitch({
  display,
  choices,
  onChoose
}: {
  display: ExternalViewerDisplay
  choices: ExternalViewerDisplay[]
  onChoose: (display: ExternalViewerDisplay) => void
}) {
  return (
    <div
      role='group'
      aria-label='Device display'
      className='flex max-w-full items-center gap-1'
    >
      {choices.map(choice => {
        const active = choice === display
        const ChoiceIcon = externalViewerDisplayIcons[choice]
        return (
          <Button
            key={choice}
            type='button'
            size='sm'
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            onClick={() => {
              if (!active) onChoose(choice)
            }}
            className='min-w-0 shrink justify-start text-xs'
          >
            <ChoiceIcon aria-hidden />
            <span className='truncate'>{externalViewerDisplayNames[choice]}</span>
          </Button>
        )
      })}
    </div>
  )
}

const externalViewerDisplayNames: Record<ExternalViewerDisplay, string> = {
  phone: 'Phone screen',
  dex: 'DeX desktop',
  second: 'Second display'
}

function ExternalLiveStream({
  deviceId,
  attachmentId,
  display,
  phoneSize,
  displaySwitch,
  displayChoice
}: {
  deviceId: string
  attachmentId: string
  display: ExternalViewerDisplay
  phoneSize: DisplayFrameSize
  displaySwitch?: ReactNode
  displayChoice?: ReactNode
}) {
  // Extra displays are landscape; keep the frame steady while the grant loads.
  const size = display === 'phone' ? phoneSize : { width: 16, height: 9 }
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
    name: display === 'phone' ? 'Device screen' : externalViewerDisplayNames[display],
    sessionId: session.id,
    clipboardPrefix: '/external-display' as const,
    displaySize: session.displaySize ?? size,
    popoutUrl: externalDeviceViewerHref(deviceId, attachmentId),
    src: getProtectedDisplaySidecarSurfaceUrl({
      surface: { viewerPath: session.viewerPath, surfaceKind: 'main' },
      baseUrl: window.location.origin,
      player: settings.player,
      settings: {
        ...settings,
        transport: isFeatureEnabled('feature.display-webrtc') ? settings.transport : 'websocket'
      },
      soundEnabled: session.audioSupported && settings.soundEnabled,
      pointer: display === 'dex' ? 'mouse' : undefined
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
          toolbarActions={displaySwitch}
          streamingSettings={
            <ViewerStreamingSettings
              running
              runtimeId={attachmentId}
              surfaces={[surface]}
              viewerSettings={settings}
              setViewerSettings={setSettings}
              streamMetrics={metrics}
              audioSupported={session.audioSupported}
              displayChoice={displayChoice}
            />
          }
        />
      </ExternalViewerControls>
    </DisplayViewerProvider>
  )
}
