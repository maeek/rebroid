'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { useInView } from '@/hooks/use-in-view'
import { getHslColorFromCharCode } from '@/lib/hsl-from-text'
import { canShowLiveSnapshot } from '@/shared/model/applications/app-gallery-status'
import { getAppStatusTone } from '@/shared/model/applications/app-status-label'
import { useApplicationSnapshot } from '@/shared/model/applications/use-application-snapshot'
import { rememberDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { containerWorkspaceFrameState, containerWorkspaceTone } from '@/shared/model/machines/container-workspace'
import { resolveAppIconUrl } from '@/shared/model/media/image-url'
import { recentMachineRef } from '@/shared/model/workflows/machine-refs'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { AppStatusIndicator } from '@/shared/ui/app-icon/app-status-indicator'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useRecentAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import {
  DeviceFrame,
  DeviceFrameSkeleton,
  DeviceStage,
  type DeviceFrameState
} from '@/shared/ui/device-frame/device-frame'
import { ExternalDeviceFrame } from '@/shared/ui/device-frame/external-device-frame'
import { machineColors } from '@/shared/ui/machine-icon/machine-color'
import { MachineIconGlyph, MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachineCaption } from '@/shared/ui/machine-state/machine-caption'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { EgressRouteKey } from '@/shared/ui/network/egress-route-key'
import { WorkspaceGlyph, WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { DeviceScreenImage } from './device-screen-image'
import { MachineScreen } from './machine-screen'
import { recentMachineScreen } from './machine-screen-sources'
import { VirtualMachineTile } from './virtual-machine-tile'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { Route } from 'next'

export type AppGalleryCardData = Pick<
  RecentApp,
  | 'id'
  | 'name'
  | 'icon'
  | 'status'
  | 'statusKey'
  | 'statusLabel'
  | 'ownerDisplayName'
  | 'canClone'
  | 'canViewSnapshot'
  | 'external'
  | 'vm'
  | 'workspace'
  | 'remote'
> & {
  href?: Route
  connectionHref?: Route
  kindLabel?: string
  detail?: string | null
  /** Configured screen size, which sets the frame shape before the device has run. */
  displaySize?: { width: number; height: number } | null
  /** The egress gateway a virtual device reaches the internet through; marked with a key. */
  egressRoute?: AndroidEgressRoute | null
}

function RecentDeviceArtwork({ app }: { app: AppGalleryCardData }) {
  if (app.workspace)
    return (
      <WorkspaceIconTile
        imageId={app.workspace.imageId}
        name={app.name}
        color={app.workspace.color}
        glyphClassName='size-6'
      />
    )
  if (app.vm || app.remote)
    return (
      <MachineIconTile
        icon={app.vm?.icon}
        name={app.name}
        color={(app.vm ?? app.remote)?.color}
        compact
        className='size-10'
        glyphClassName='size-6'
      />
    )
  if (app.connectionHref) return <ExternalDeviceArtwork className='size-10' />
  return (
    <AppIcon
      appName={app.name}
      icon={app.icon}
      className='size-10 shrink-0'
    />
  )
}

export const AppGalleryTile = ({ app }: { app?: AppGalleryCardData }) => {
  const t = useTranslations('sharedUi.appCard')
  const statusText = useRecentAppStatusLabel()
  return (
    <div className='flex min-h-[4.75rem] min-w-0 items-center gap-3 py-4 pl-4 pr-12 text-left touch:pr-14'>
      {app ? <RecentDeviceArtwork app={app} /> : <Skeleton className='size-10 shrink-0' />}
      {app ? (
        <div className='grid min-w-0 flex-1 gap-1'>
          <div className='flex min-w-0 items-baseline gap-2'>
            <span
              className='truncate text-sm font-medium'
              title={app.name}
            >
              {app.name}
            </span>
            {app.kindLabel ? <span className='shrink-0 text-xs text-foreground-muted'>{app.kindLabel}</span> : null}
            {!app.kindLabel && app.ownerDisplayName ? (
              <span
                className='max-w-[50%] shrink-0 truncate text-xs text-foreground-muted'
                title={app.ownerDisplayName}
              >
                {app.ownerDisplayName}
              </span>
            ) : null}
          </div>
          <div className='flex h-5 min-w-0 items-center gap-2'>
            {app.ownerDisplayName ? (
              <span className='shrink-0 border-r border-surface-border pr-2 text-xs text-foreground-muted'>
                {t('administratorView')}
              </span>
            ) : null}
            {app.status ? (
              <AppStatusIndicator
                status={app.status}
                statusKey={app.statusKey}
                label={statusText(app) ?? app.status}
              />
            ) : null}
            {!app.status && app.statusLabel ? (
              <span className='truncate text-xs text-foreground-muted'>{statusText(app)}</span>
            ) : null}
            <MachineRunMark machine={recentMachineRef(app)} />
          </div>
        </div>
      ) : (
        <div className='grid min-w-0 gap-1'>
          <Skeleton className='h-4 w-24 max-w-full' />
          <Skeleton className='h-3 w-14' />
        </div>
      )}
    </div>
  )
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1)

const frameStateFor = (status: AppGalleryCardData['status']): DeviceFrameState => {
  if (status === 'running') return 'live'
  if (status === 'removed') return 'off'
  return 'idle'
}

/** The app icon, blurred, tints the screen; text icons use their generated colour instead. */
function AppScreenBackdrop({ app }: { app: AppGalleryCardData }) {
  const [failed, setFailed] = useState(false)
  if (app.icon && !failed)
    return (
      <img
        src={resolveAppIconUrl(app.icon)}
        alt=''
        draggable={false}
        onError={() => setFailed(true)}
      />
    )
  return <span style={{ display: 'block', backgroundColor: getHslColorFromCharCode(app.name, '70%', '45%') }} />
}

/** A running device's latest screenshot, captured only while its tile is near the viewport. Mount it only while running,
 *  so stopping the device cancels a capture in flight. */
function VirtualDeviceScreen({ app }: { app: AppGalleryCardData }) {
  const t = useTranslations('sharedUi.appCard')
  const node = useRef<HTMLSpanElement>(null)
  const visible = useInView(node)
  const { snapshot } = useApplicationSnapshot(app.id, visible)
  const [failed, setFailed] = useState<string>()
  const src = snapshot && failed !== snapshot.dataUrl ? snapshot.dataUrl : undefined
  return (
    <span
      ref={node}
      className='block size-full'
    >
      {src ? (
        <DeviceScreenImage
          preview={{
            src,
            alt: t('screenOf', { name: app.name }),
            onLoad: (width, height) => rememberDeviceScreenRatio(app.id, width, height),
            onError: () => setFailed(src)
          }}
        />
      ) : null}
    </span>
  )
}

export function VirtualDeviceTile({ app }: { app?: AppGalleryCardData }) {
  const typeName = useTranslations('machines.source')
  const statusText = useRecentAppStatusLabel()
  if (!app)
    return (
      <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2'>
        <DeviceFrameSkeleton />
        <Skeleton className='mt-2.5 h-4 w-20 max-w-full' />
        <Skeleton className='mt-1.5 h-3 w-14 max-w-full' />
      </div>
    )
  if (app.vm)
    return (
      <VirtualMachineTile
        name={app.name}
        vm={app.vm}
      />
    )
  if (app.workspace) {
    const { condition, imageId, color } = app.workspace
    const screen = recentMachineScreen(app)
    return (
      <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
        <DeviceStage>
          <DesktopFrame
            state={containerWorkspaceFrameState(condition)}
            status={{ label: statusText(app) ?? '', tone: containerWorkspaceTone(condition) }}
            tint={machineColors({ name: app.name, color })?.background}
            media={screen ? <MachineScreen {...screen} /> : undefined}
          >
            <WorkspaceGlyph
              imageId={imageId}
              className='size-7'
              stroke={1.5}
            />
          </DesktopFrame>
        </DeviceStage>
        <DeviceTileCaption
          name={app.name}
          machine={recentMachineRef(app)}
          type={typeName('container')}
          detail={app.ownerDisplayName}
        />
      </div>
    )
  }
  if (app.remote)
    return (
      <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
        <DeviceStage>
          <DesktopFrame
            state='idle'
            tint={machineColors({ name: app.name, color: app.remote.color })?.background}
          >
            <MachineIconGlyph
              icon={null}
              className='size-7'
              stroke={1.5}
            />
          </DesktopFrame>
        </DeviceStage>
        <DeviceTileCaption
          name={app.name}
          machine={recentMachineRef(app)}
          type={typeName('remote')}
          detail={app.ownerDisplayName ?? `${app.remote.protocol.toUpperCase()} · ${app.remote.address}`}
        />
      </div>
    )
  if (app.external)
    return (
      <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
        <DeviceStage>
          <ExternalDeviceFrame state={app.external.state} />
        </DeviceStage>
        <DeviceTileCaption
          name={app.name}
          machine={recentMachineRef(app)}
          type={typeName('external')}
          detail={app.ownerDisplayName}
        />
      </div>
    )
  const statusLabel = capitalize(statusText(app) ?? '')
  const tone = app.status ? getAppStatusTone(app.status, app.statusKey) : 'neutral'
  const detail = app.ownerDisplayName ?? app.detail
  return (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      <DeviceStage>
        <DeviceFrame
          state={frameStateFor(app.status)}
          status={statusLabel ? { label: statusLabel, tone } : undefined}
          backdrop={<AppScreenBackdrop app={app} />}
          media={canShowLiveSnapshot(app) ? <VirtualDeviceScreen app={app} /> : undefined}
        >
          <AppIcon
            appName={app.name}
            icon={app.icon}
            className='size-[min(3rem,42cqi)] shrink-0 text-[min(1rem,14cqi)] shadow-[0_6px_14px_-6px_rgb(0_0_0/60%)]'
          />
        </DeviceFrame>
      </DeviceStage>
      <DeviceTileCaption
        name={app.name}
        machine={recentMachineRef(app)}
        type={typeName('managed')}
        detail={detail}
        egressRoute={app.egressRoute}
      />
    </div>
  )
}

/** The name of a machine, and under it what kind of machine it is, with what else tells it apart. */
function DeviceTileCaption({
  name,
  type,
  detail,
  machine,
  egressRoute
}: {
  name: string
  type: string
  machine: WorkflowMachineRef | null
  detail?: string | null
  egressRoute?: AndroidEgressRoute | null
}) {
  const line = [type, detail].filter(Boolean).join(' · ')
  return (
    <>
      <span
        className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
        title={name}
      >
        {egressRoute ? (
          <EgressRouteKey
            route={egressRoute}
            className='me-1'
          />
        ) : null}
        {name}
      </span>
      <span className='flex h-4 w-full min-w-0 justify-center'>
        <MachineCaption
          machine={machine}
          detail={line}
        />
      </span>
    </>
  )
}
