'use client'

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStartAtTop } from '@/hooks/use-start-at-top'
import {
  externalDeviceHref,
  externalDevicePage,
  externalDeviceViews,
  linkedAttachment
} from '@/shared/model/applications/external-device-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useKnownExternalDevice, type KnownExternalDevice } from '@/shared/model/machines/known-machines'
import { useShellUser } from '@/shared/model/shell-user-context'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { AppDeviceLayout } from '@/shared/ui/device-page/app-device-layout'
import { AppResourceLayout } from '@/shared/ui/device-page/app-resource-layout'
import { MobileDeviceViewerButton } from '@/shared/ui/device-page/mobile-device-action-slot'
import { PageTop } from '@/shared/ui/page/page-top'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { AppViewerHeading } from '../../viewer/components/heading'
import { RuntimeToolsPanelLoading } from '../../viewer/tools/runtime-tools-panel/runtime-tools-panel-loading'
import { ExternalViewerPane } from '../external-viewer/page-client'
import { ConnectionSetupLoading } from './connection-setup-art'
import { DeviceDisconnectButton, DeviceDisconnectProvider } from './device-disconnect'
import { deviceProfileFields } from './device-profile'
import { externalDeviceViewsFor } from './device-views'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'

// Loading rows use the same labels as a loaded device, so the panel keeps its shape.
const loadingConnection: ExternalDevice['connection'] = {
  state: 'disconnected',
  failure: null,
  attemptId: null,
  attachmentId: null,
  observedAt: null
}

export function DeviceDetails({ device }: { device?: ExternalDevice }) {
  const t = useTranslations('applications.externalDevices')
  const stateLabel = useExternalDeviceStateLabel()
  return (
    <Section
      surface='panel'
      title={t('details.title')}
    >
      <DetailFields
        loading={!device}
        fields={[
          ...deviceProfileFields(t, device?.connection ?? loadingConnection),
          {
            label: t('details.connectionType'),
            value: device?.transport === 'usb' ? t('details.usb') : t('details.tcp')
          },
          { label: t('details.connectionStatus'), value: device && stateLabel(device.connection.state) },
          {
            label: t('details.lastChecked'),
            value: device?.connection.observedAt ? (
              <DateTimeValue value={device.connection.observedAt} />
            ) : (
              t('details.awaitingFirstConnection')
            )
          },
          { label: t('details.registered'), value: device && <DateTimeValue value={device.createdAt} /> }
        ]}
      />
    </Section>
  )
}

export function DeviceDetailShell({
  id: idInAddress,
  device,
  known,
  canUse,
  canConnect = false,
  canDisconnect = canUse,
  attachmentId,
  staleLink,
  openScreen = false,
  views,
  view = 'overview',
  children,
  loading = false
}: {
  /** The device's id, while it is not read yet. */
  id?: string
  device?: ExternalDevice
  /** What a list knows of the device, while it is not read yet. */
  known?: KnownExternalDevice
  canUse?: boolean
  canConnect?: boolean
  canDisconnect?: boolean
  attachmentId?: string | null
  staleLink?: boolean
  openScreen?: boolean
  views: ExternalDeviceView[]
  view?: ExternalDeviceView
  children: ReactNode
  loading?: boolean
}) {
  const stateLabel = useExternalDeviceStateLabel()
  const id = device?.id ?? idInAddress
  const shown = device ? { name: device.name, state: device.connection.state } : known
  const identity = shown && {
    id,
    name: shown.name,
    status: stateLabel(shown.state),
    ready: shown.state === 'ready'
  }
  return (
    <DeviceDisconnectProvider deviceId={device?.id}>
      <AppDeviceLayout
        page={externalDevicePage(view)}
        key={device?.id}
        view={view}
        contained={view === 'ai-agent'}
        externalDevice={identity}
        initialPane={openScreen ? 'device' : 'section'}
        liveScreenAvailable={Boolean(attachmentId)}
        loading={loading}
        viewer={
          <ExternalViewerPane
            key={attachmentId ?? device?.id}
            device={device ?? known?.device}
            canUse={canUse}
            canConnect={canConnect}
            attachmentId={attachmentId}
            staleLink={staleLink}
            onConnectionTab={view === 'connection'}
            loading={loading}
          />
        }
      >
        <AppResourceLayout
          workspace={view === 'ai-agent'}
          heading={
            <AppViewerHeading
              externalDevice={identity}
              loading={loading}
              showStatusBadge
            >
              {canDisconnect && !loading && identity?.ready && <DeviceDisconnectButton />}
            </AppViewerHeading>
          }
          navigation={
            <DeviceSections
              id={id}
              view={view}
              views={views}
            />
          }
          status={null}
        >
          {children}
        </AppResourceLayout>
      </AppDeviceLayout>
    </DeviceDisconnectProvider>
  )
}

function DeviceSections({ id, view, views }: { id?: string; view: ExternalDeviceView; views: ExternalDeviceView[] }) {
  const t = useTranslations('applications.externalDevices')
  const leadingAction = useContext(MobileDeviceViewerButton)
  return (
    <ResourceNavigation
      label={t('details.sections')}
      preserveScroll
      leadingAction={leadingAction}
      items={views.map(item => ({
        id: item,
        label: t(`views.${item}`),
        href: id ? externalDeviceHref(id, item) : undefined,
        current: view === item
      }))}
    />
  )
}

const loadingPanelTitles = {
  activity: 'views.activity',
  diagnostics: 'tools.logsTitle',
  workflows: 'views.workflows'
} as const

/** The whole page while the device loads, shaped like the section the address names. */
export function ExternalDeviceDetailLoading() {
  useStartAtTop()
  const view = useRouteSection(externalDeviceViews)
  const { id } = useParams<{ id?: string }>() ?? {}
  const user = useShellUser()
  const { isFeatureEnabled } = useFeatureFlags()
  const known = useKnownExternalDevice(id)
  const views = externalDeviceViewsFor({
    permissions: user?.permissions ?? {},
    isAdmin: user?.isPlatformAdmin ?? false,
    owned: !known?.device || known.device.ownerUserId === user?.id,
    enabled: isFeatureEnabled
  })
  return (
    <DeviceDetailShell
      id={id}
      known={known}
      views={views}
      view={view}
      loading
    >
      <DeviceSectionLoading
        view={view}
        device={known?.device}
      />
    </DeviceDetailShell>
  )
}

const FrameDevice = createContext<ExternalDevice | null>(null)

/** The device's page around its open section, which the address names. It stays mounted while the sections change. */
export function ExternalDeviceFrame({
  device,
  views,
  canUse,
  canConnect,
  canDisconnect,
  currentAttachment,
  children
}: {
  device: ExternalDevice
  views: ExternalDeviceView[]
  canUse: boolean
  canConnect: boolean
  canDisconnect: boolean
  currentAttachment: string | null
  children: ReactNode
}) {
  const link = useSearchParams().get('attachment')
  const { stale, attachmentId } = linkedAttachment(link, currentAttachment)
  return (
    <FrameDevice value={device}>
      <DeviceDetailShell
        views={views}
        view={useRouteSection(views)}
        device={device}
        canUse={canUse}
        canConnect={canConnect}
        canDisconnect={canDisconnect}
        attachmentId={canUse ? attachmentId : null}
        staleLink={stale}
        openScreen={Boolean(link && attachmentId && canUse)}
      >
        {children}
      </DeviceDetailShell>
    </FrameDevice>
  )
}

/** Each section reads the device as it opens. When it finds another connection than the frame shows, both are read again. */
export function FrameFollowsDevice({ device }: { device: ExternalDevice }) {
  const router = useRouter()
  const shown = useContext(FrameDevice)?.connection
  const changed = shown?.state !== device.connection.state || shown.attachmentId !== device.connection.attachmentId
  useEffect(() => {
    if (changed) router.refresh()
  }, [changed, router])
  return null
}

/** The open section while it loads; the frame around it stays. */
export function ExternalDeviceSectionLoading() {
  const t = useTranslations('applications.externalDevices.detail')
  const view = useRouteSection(externalDeviceViews)
  const device = useContext(FrameDevice)
  const connection = device?.connection
  return (
    <>
      <PageTop />
      {view === 'connection' && connection?.state === 'ready' && connection.attachmentId ? (
        <Notice
          loading
          title={t('checkingConnection')}
        />
      ) : (
        <DeviceSectionLoading
          view={view}
          device={device ?? undefined}
        />
      )}
    </>
  )
}

function DeviceSectionLoading({ view, device }: { view: ExternalDeviceView; device?: ExternalDevice }) {
  const t = useTranslations('applications.externalDevices')
  if (view === 'connection') return <ConnectionSetupLoading />
  if (view === 'overview') return <DeviceDetails device={device} />
  if (view === 'ai-agent') return <RuntimeToolsPanelLoading toolId={view} />
  return (
    <Section
      surface='panel'
      title={t(loadingPanelTitles[view])}
    >
      <Skeleton className='h-4 w-full max-w-sm' />
      <Skeleton className='h-9 w-36' />
    </Section>
  )
}
