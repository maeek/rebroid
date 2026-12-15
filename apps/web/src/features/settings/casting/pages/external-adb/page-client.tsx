'use client'

import { useState } from 'react'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useRefreshResult } from '@/hooks/use-refresh-action'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { readExternalBrokerAvailabilityAction } from '@/server/orchestrator/external-devices/broker-actions'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { CastingSessionsSection } from '../../casting-sessions-section'
import { useCastingSidecarController } from '../../use-casting-sidecar-controller'
import { AllowedEndpointsSection } from './allowed-endpoints-section'
import { RememberedDevicesSection } from './remembered-devices-section'
import type { CastingApplication } from '../../casting-sidecar-utils'
import type { DisplaySidecarSession, ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type {
  ExternalDevice,
  ExternalDeviceAvailability,
  ExternalDeviceTrustPolicy,
  ExternalTcpPolicy
} from '@/shared/contracts/external-device'

const brokerStatus = {
  available: {
    label: 'Available',
    detail: 'The broker is ready to verify external devices and serve their viewer sessions.'
  },
  feature_disabled: {
    label: 'External devices are off',
    detail: 'Turn on External devices in Feature management to allow enrollment and attachments.'
  },
  not_configured: {
    label: 'Broker not configured',
    detail: 'Configure the external ADB broker in the deployment to allow device connections.'
  },
  broker_unavailable: {
    label: 'Broker unavailable',
    detail: 'Rebroid could not reach or authenticate with the external ADB broker.'
  }
} satisfies Record<ExternalDeviceAvailability['status'], { label: string; detail: string }>

const usbStatus = { configured: 'Available', not_configured: 'Not configured', unavailable: 'USB mount unavailable' }

const asHealth = (availability?: ExternalDeviceAvailability): ServiceHealth => ({
  ok: availability?.enabled === true,
  status: availability?.enabled ? 'healthy' : 'offline',
  message: availability ? brokerStatus[availability.status].detail : '',
  details: {
    usb: availability?.usb ? usbStatus[availability.usb] : 'Unknown',
    statusLabel: availability ? brokerStatus[availability.status].label : ''
  }
})

const readHealth = async () => asHealth(await readExternalBrokerAvailabilityAction())
const noApplications: CastingApplication[] = []

export const ExternalAdbPageClient = ({
  availability,
  container,
  policy,
  trustPolicy,
  rememberedDevices,
  owners,
  sessions,
  loading = false
}: {
  container?: ServiceContainer
  availability?: ExternalDeviceAvailability
  policy?: ExternalTcpPolicy
  trustPolicy?: ExternalDeviceTrustPolicy
  /** Remembered devices of every account; `null` when the orchestrator could not list them. */
  rememberedDevices?: ExternalDevice[] | null
  owners: Array<{ id: string; name: string }>
  sessions: DisplaySidecarSession[] | null
  loading?: boolean
}) => {
  const [refreshKey, setRefreshKey] = useState(0)
  const { isRefreshing: refreshingPage, refresh: refreshPage } = useRouterRefresh()
  const { refreshResult, complete: onRefreshComplete } = useRefreshResult()
  const controller = useCastingSidecarController({
    initialHealth: asHealth(availability),
    initialSessions: sessions ?? [],
    applications: noApplications,
    provider: 'external',
    readHealth,
    refreshKey,
    onRefreshComplete
  })
  const { usb, statusLabel } = controller.health.details ?? {}
  const brokerLabel = typeof statusLabel === 'string' ? statusLabel : undefined

  return (
    <ServiceDetailLayout
      title='External devices (ADB)'
      navigation={{ section: { label: 'Administration', href: '/admin' } }}
      health={controller.health}
      healthNotice={{
        title: brokerLabel,
        description: controller.health.message
      }}
      loading={loading}
      gridToolbar
      refresh={
        <PlatformPageRefreshButton
          refreshResult={refreshResult}
          disabled={loading}
          isRefreshing={refreshingPage || controller.busy === 'refresh'}
          onRefresh={() => {
            setRefreshKey(current => current + 1)
            refreshPage()
          }}
        />
      }
    >
      <Section
        surface='panel'
        title='External device broker'
        description='Handles device verification and viewer sessions for phones and Android VMs.'
        actions={
          !loading && controller.health.ok ? (
            <ResourceLink
              href='/devices'
              className='text-xs'
            >
              Devices
            </ResourceLink>
          ) : undefined
        }
      >
        <DetailFields
          loading={loading}
          fields={[
            { label: 'Broker status', value: brokerLabel },
            { label: 'USB enrollment', value: typeof usb === 'string' ? usb : 'Unknown' },
            ...(container && !refreshingPage ? [serviceContainerField(container)] : [])
          ]}
        />
        {container && !refreshingPage && (
          <ServiceConnectionLinks
            containerId={container.id}
            serviceName='external device broker'
            showContainerLink={false}
          />
        )}
      </Section>
      <AllowedEndpointsSection
        key={policy?.revision}
        initialPolicy={policy}
      />
      <RememberedDevicesSection
        key={trustPolicy ? 'loaded' : 'loading'}
        initialPolicy={trustPolicy}
        devices={rememberedDevices}
        owners={owners}
        loading={loading}
      />
      {!loading && sessions === null && !controller.sessions.length ? (
        <Notice
          tone='warning'
          title='Viewer sessions unavailable'
          description='Refresh to retry reading sessions from the broker.'
        />
      ) : null}
      {loading || controller.health.ok || controller.sessions.length ? (
        <CastingSessionsSection
          loading={loading}
          controller={controller}
          applications={noApplications}
          owners={owners}
          emptyDescription='Open a verified external device in the viewer to start a session.'
        />
      ) : null}
    </ServiceDetailLayout>
  )
}

export const ExternalAdbPageLoading = () => (
  <ExternalAdbPageClient
    loading
    owners={[]}
    sessions={[]}
  />
)
