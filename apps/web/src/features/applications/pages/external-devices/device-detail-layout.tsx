'use client'

import { useContext, type ReactNode } from 'react'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViews
} from '@/shared/model/applications/external-device-links'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { AppDeviceLayout } from '../../detail/app-device-layout'
import { AppResourceLayout } from '../../detail/app-resource-layout'
import { MobileDeviceViewerButton } from '../../detail/mobile-device-action-slot'
import { AppViewerHeading } from '../../viewer/components/heading'
import { RuntimeToolsPanelLoading } from '../../viewer/tools/runtime-tools-panel/runtime-tools-panel-loading'
import { ExternalViewerPane } from '../external-viewer/page-client'
import { ConnectionSetupLoading } from './connection-setup-art'
import { DeviceDisconnectButton, DeviceDisconnectProvider } from './device-disconnect'
import { deviceProfileFields } from './device-profile'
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
  return (
    <Section
      surface='panel'
      title='Device details'
    >
      <DetailFields
        loading={!device}
        fields={[
          ...deviceProfileFields(device?.connection ?? loadingConnection),
          { label: 'Connection type', value: device?.transport === 'usb' ? 'USB' : 'ADB over TCP' },
          { label: 'Connection status', value: device && externalDeviceStatusLabel[device.connection.state] },
          {
            label: 'Last checked',
            value: device?.connection.observedAt ? (
              <DateTimeValue value={device.connection.observedAt} />
            ) : (
              'Awaiting first connection'
            )
          },
          { label: 'Registered', value: device && <DateTimeValue value={device.createdAt} /> }
        ]}
      />
    </Section>
  )
}

export function DeviceDetailShell({
  device,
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
  device?: ExternalDevice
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
  const identity = device && {
    name: device.name,
    status: externalDeviceStatusLabel[device.connection.state],
    ready: device.connection.state === 'ready'
  }
  return (
    <DeviceDisconnectProvider deviceId={device?.id}>
      <AppDeviceLayout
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
            device={device}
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
              {canDisconnect && identity?.ready && <DeviceDisconnectButton />}
            </AppViewerHeading>
          }
          navigation={
            <DeviceSections
              id={device?.id}
              view={view}
              views={views}
              loading={loading}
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

function DeviceSections({
  id,
  view,
  views,
  loading
}: {
  id?: string
  view: ExternalDeviceView
  views: ExternalDeviceView[]
  loading: boolean
}) {
  const leadingAction = useContext(MobileDeviceViewerButton)
  if (loading)
    return (
      <div
        aria-hidden
        className='flex min-h-11 items-center gap-3'
      >
        <Skeleton className='h-4 w-16' />
        <Skeleton className='h-4 w-20' />
      </div>
    )
  return (
    <ResourceNavigation
      label='Device sections'
      preserveScroll
      leadingAction={leadingAction}
      items={views.map(item => ({
        id: item,
        label: externalDeviceViews[item],
        href: id ? externalDeviceHref(id, item) : undefined,
        current: view === item
      }))}
    />
  )
}

const loadingPanelTitles = {
  activity: 'Activity',
  diagnostics: 'Android logs',
  workflows: 'Workflows'
} as const

export function ExternalDeviceDetailLoading({ requested }: { requested?: string | null } = {}) {
  let view: ExternalDeviceView | undefined
  if (requested !== undefined) {
    view = requested && Object.hasOwn(externalDeviceViews, requested) ? (requested as ExternalDeviceView) : 'overview'
  }
  return (
    <DeviceDetailShell
      views={[]}
      view={view}
      loading
    >
      <DeviceSectionLoading view={view} />
    </DeviceDetailShell>
  )
}

export function DeviceSectionLoading({ view }: { view?: ExternalDeviceView }) {
  if (view === 'connection') return <ConnectionSetupLoading />
  if (view === 'overview') return <DeviceDetails />
  if (view === 'ai-agent') return <RuntimeToolsPanelLoading toolId={view} />
  if (view)
    return (
      <Section
        surface='panel'
        title={loadingPanelTitles[view]}
      >
        <Skeleton className='h-4 w-full max-w-sm' />
        <Skeleton className='h-9 w-36' />
      </Section>
    )
  return null
}
