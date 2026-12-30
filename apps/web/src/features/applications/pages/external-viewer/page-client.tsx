'use client'

import { useContext, useState, type ReactNode } from 'react'
import { IconDeviceDesktop, IconDeviceMobile, IconLayoutBoard, type Icon } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath, type ExternalDevice } from '@/shared/contracts/external-device'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { DisplayViewerVisibility } from '@/shared/ui/device-page/display-viewer-visibility'
import { ViewerStreamingSettings } from '../../detail/app-viewer-streaming-settings'
import { createViewerStreamMetrics } from '../../detail/viewer-stream-metrics'
import { DisplayViewerProvider } from '../../viewer/display/display-viewer-shell/display-viewer-context'
import { DisplayViewerShellContent } from '../../viewer/display/display-viewer-shell/display-viewer-shell'
import {
  getViewerFrameStyle,
  viewerFrameClassName,
  viewerFrameLayoutForSize
} from '../../viewer/player/android-viewer-layout'
import { ViewerPlaceholderScreen } from '../../viewer/player/viewer-placeholder-screen'
import { loadViewerSettings } from '../../viewer/settings/viewer-settings'
import {
  setExternalViewerDisplay,
  useExternalViewerDesktopMode,
  useExternalViewerDisplay
} from './external-viewer-display'
import {
  externalViewerSurface,
  useExternalViewerDisplayName,
  useExternalViewerGrant,
  useExternalViewerSurfaceName
} from './external-viewer-stream'
import { ExternalViewerControls } from './viewer-controls'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'
import type { DisplayFrameSize } from '@rebroid/core/android/viewer-stream'
import type { Route } from 'next'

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
  const t = useTranslations('applications.externalViewer')
  const stateLabel = useExternalDeviceStateLabel()
  const visible = useContext(DisplayViewerVisibility)
  const size = device?.connection.displaySize ?? { width: 9, height: 20 }
  const style = getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))
  if (loading || (canUse && attachmentId && !visible))
    return (
      <div
        className='rounded-overlay bg-black'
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
  let title = t('privateTitle')
  let description = t('privateDescription')
  if (canUse) {
    title = staleLink ? t('staleTitle') : stateLabel(device.connection.state)
    description = staleLink ? t('staleDescription') : t('connectDescription')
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
  const t = useTranslations('applications.externalViewer')
  const stateLabel = useExternalDeviceStateLabel()
  const failureText = useFailureText()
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
      setError(failureText.message(cause, t('serviceFallback')))
      setPending(false)
    }
  }
  return (
    <ExternalViewerPlaceholder
      size={size}
      title={error ? t('couldNotConnect') : stateLabel(device.connection.state)}
      description={error ?? t('connectNamed', { name: device.name })}
      alert={Boolean(error)}
      choices={
        <div className='flex flex-wrap justify-center gap-2'>
          <MutationButton
            pending={pending}
            pendingLabel={t('connecting')}
            onClick={() => void connect()}
          >
            {t('connect')}
          </MutationButton>
          <Button
            variant='outline'
            asChild
          >
            <Link href={connectionHref}>{t('connectionDetails')}</Link>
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
  choices
}: {
  size: DisplayFrameSize
  title: string
  description: string
  connectionHref?: Route
  retry?: () => void
  alert?: boolean
  choices?: ReactNode
}) {
  const t = useTranslations('applications.externalViewer')
  return (
    <div
      data-viewer-frame
      className={viewerFrameClassName}
      style={getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))}
    >
      <div className='relative min-h-0 flex-1 overflow-hidden rounded-overlay bg-black'>
        <ViewerPlaceholderScreen
          role={alert ? 'alert' : 'status'}
          artwork={<ExternalDeviceArtwork className='size-24' />}
          placeholder={{
            title,
            description,
            mood: alert ? 'lost' : 'adrift',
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
                    {t('reconnectViewer')}
                  </Button>
                )}
                {connectionHref && (
                  <Button
                    variant='outline'
                    asChild
                  >
                    <Link href={connectionHref}>{t('connectionDetails')}</Link>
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
  capabilities: Pick<ExternalDevice['connection'], 'desktopMode' | 'virtualDisplays' | 'profile'>
  size: DisplayFrameSize
}) {
  const t = useTranslations('applications.externalViewer')
  const displayName = useExternalViewerDisplayName()
  const { display, choices } = useExternalViewerDisplay(deviceId, capabilities)
  const { offered, desktopMode, setDesktopMode } = useExternalViewerDesktopMode(deviceId, display, capabilities)
  const choose = (next: ExternalViewerDisplay) => setExternalViewerDisplay(deviceId, next)
  // Nothing streams until a DeX-capable device has a chosen display.
  if (!display)
    return (
      <ExternalViewerPlaceholder
        size={size}
        title={t('chooseDisplay.title')}
        description={t('chooseDisplay.description')}
        choices={
          <div className='flex flex-wrap justify-center gap-2'>
            <Button
              variant='secondary'
              onClick={() => choose('dex')}
            >
              {displayName('dex')}
            </Button>
            <Button
              variant='outline'
              onClick={() => choose('phone')}
            >
              {displayName('phone')}
            </Button>
          </div>
        }
      />
    )
  return (
    <ExternalLiveStream
      key={`${display}:${desktopMode}`}
      deviceId={deviceId}
      attachmentId={attachmentId}
      display={display}
      desktopMode={desktopMode}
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
          <>
            <FormField
              label={t('displayField.label')}
              description={t('displayField.description')}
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
                  <SelectValue>{displayName(display)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {choices.map(value => (
                    <SelectItem
                      key={value}
                      value={value}
                    >
                      {displayName(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {offered ? (
              <FormField
                label={t('desktopMode.label')}
                description={t('desktopMode.description')}
                layout='horizontal'
                className='mb-6'
              >
                <Switch
                  checked={desktopMode}
                  onCheckedChange={setDesktopMode}
                />
              </FormField>
            ) : null}
          </>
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
  const t = useTranslations('applications.externalViewer')
  const displayName = useExternalViewerDisplayName()
  return (
    <div
      role='group'
      aria-label={t('displayGroup')}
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
            <span className='truncate'>{displayName(choice)}</span>
          </Button>
        )
      })}
    </div>
  )
}

function ExternalLiveStream({
  deviceId,
  attachmentId,
  display,
  desktopMode,
  phoneSize,
  displaySwitch,
  displayChoice
}: {
  deviceId: string
  attachmentId: string
  display: ExternalViewerDisplay
  desktopMode: boolean
  phoneSize: DisplayFrameSize
  displaySwitch?: ReactNode
  displayChoice?: ReactNode
}) {
  // Extra displays are landscape; keep the frame steady while the grant loads.
  const t = useTranslations('applications.externalViewer')
  const surfaceName = useExternalViewerSurfaceName()
  const size = display === 'phone' ? phoneSize : { width: 16, height: 9 }
  const { grant, grantRevision, failure, retry } = useExternalViewerGrant(deviceId, attachmentId, display, desktopMode)
  const [settings, setSettings] = useState(() => ({ ...loadViewerSettings(), soundEnabled: false }))
  const [metrics] = useState(createViewerStreamMetrics)
  const { isFeatureEnabled } = useFeatureFlags()
  if (failure)
    return (
      <ExternalViewerPlaceholder
        size={size}
        title={t('unavailableTitle')}
        description={failure}
        connectionHref={externalDeviceHref(deviceId, 'connection')}
        retry={retry}
      />
    )
  if (!grant)
    return (
      <div
        className='rounded-overlay bg-black'
        style={getViewerFrameStyle(viewerFrameLayoutForSize(size.width, size.height))}
      />
    )
  const session = grant.session
  const surface = externalViewerSurface({
    deviceId,
    attachmentId,
    display,
    grant,
    size,
    settings,
    webrtcEnabled: isFeatureEnabled('feature.display-webrtc'),
    name: surfaceName(display)
  })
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
