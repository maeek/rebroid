import type { ReactNode } from 'react'
import { IconActivity, IconHome, IconPlugConnected, IconRobot, IconSparkles, IconTerminal2 } from '@tabler/icons-react'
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

const icons = {
  overview: IconHome,
  connection: IconPlugConnected,
  activity: IconActivity,
  diagnostics: IconTerminal2,
  workflows: IconRobot,
  'ai-agent': IconSparkles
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
  description,
  actions,
  loading = false
}: {
  id?: string
  title: string
  views: ExternalDeviceView[]
  view?: ExternalDeviceView
  children: ReactNode
  description?: ReactNode
  actions?: ReactNode
  loading?: boolean
}) {
  return (
    <StandardPage className={view === 'connection' ? setupStyles.page : undefined}>
      <PageHeader
        title={title}
        section={{ label: 'External devices', href: '/devices' }}
        description={description}
        actions={actions}
      />
      <PageContent className={view === 'connection' ? setupStyles.pageContent : undefined}>
        <ResourceNavigation
          label='Device sections'
          items={views.map(item => {
            const Icon = icons[item]
            return {
              id: item,
              label: externalDeviceViews[item],
              href: id && !loading ? externalDeviceHref(id, item) : undefined,
              current: view === item,
              icon: <Icon className='size-4' />
            }
          })}
        />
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
  const views: ExternalDeviceView[] = ['overview', 'connection']
  if (view && !views.includes(view)) views.push(view)
  let content: ReactNode
  if (view === 'connection') content = <ConnectionSetupLoading />
  else if (view === 'overview') content = <DeviceDetails />
  else if (view)
    content = (
      <Section
        surface='panel'
        title={loadingPanelTitles[view]}
      >
        <Skeleton className='h-4 w-full max-w-sm' />
        <Skeleton className='h-9 w-36' />
      </Section>
    )
  return (
    <DeviceDetailShell
      title='External device'
      description={
        <Skeleton
          as='span'
          className='block w-32'
          style={{ height: '1lh' }}
        />
      }
      views={views}
      view={view}
      loading
    >
      {content}
    </DeviceDetailShell>
  )
}
