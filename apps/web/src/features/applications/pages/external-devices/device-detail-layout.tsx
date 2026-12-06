import type { ReactNode } from 'react'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViews
} from '@/shared/model/applications/external-device-links'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ConnectionSetupLoading } from './connection-setup-art'
import setupStyles from './connection-setup.module.css'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'

export function DeviceDetails({ device }: { device?: ExternalDevice }) {
  return (
    <Section
      surface='panel'
      title='Device details'
    >
      <DetailFields
        loading={!device}
        fields={[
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
  id,
  title,
  views,
  view,
  children,
  actions,
  loading = false
}: {
  id?: string
  title: string
  views: ExternalDeviceView[]
  view?: ExternalDeviceView
  children: ReactNode
  actions?: ReactNode
  loading?: boolean
}) {
  return (
    <StandardPage className={view === 'connection' ? setupStyles.page : undefined}>
      <PageHeader
        title={title}
        section={{ label: 'Devices', href: '/devices' }}
        actions={actions}
      />
      <PageContent className={view === 'connection' ? setupStyles.pageContent : undefined}>
        {loading ? (
          <div
            aria-hidden
            className='flex min-h-11 items-center gap-3'
          >
            <Skeleton className='h-4 w-16' />
            <Skeleton className='h-4 w-20' />
          </div>
        ) : (
          <ResourceNavigation
            label='Device sections'
            items={views.map(item => ({
              id: item,
              label: externalDeviceViews[item],
              href: id ? externalDeviceHref(id, item) : undefined,
              current: view === item
            }))}
          />
        )}
        {children}
      </PageContent>
    </StandardPage>
  )
}

const loadingPanelTitles = {
  activity: 'Activity',
  diagnostics: 'Android logs',
  workflows: 'Workflows',
  'ai-agent': 'AI device agent'
} as const

export function ExternalDeviceDetailLoading({ requested }: { requested?: string | null } = {}) {
  let view: ExternalDeviceView | undefined
  if (requested !== undefined) {
    view = requested && Object.hasOwn(externalDeviceViews, requested) ? (requested as ExternalDeviceView) : 'overview'
  }
  return (
    <DeviceDetailShell
      title='External device'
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
