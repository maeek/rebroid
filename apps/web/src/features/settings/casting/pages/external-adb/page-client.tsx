'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useRefreshResult } from '@/hooks/use-refresh-action'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { readExternalBrokerAvailabilityAction } from '@/server/orchestrator/external-devices/broker-actions'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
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
import type { Streamed } from '@/shared/model/streamed'

type CastingTranslator = ReturnType<typeof useTranslations<'settingsCasting.externalAdb'>>

/** The broker's availability as service health, with its status and USB state as display text. */
const asHealth = (t: CastingTranslator, availability?: ExternalDeviceAvailability): ServiceHealth => ({
  ok: availability?.enabled === true,
  status: availability?.enabled ? 'healthy' : 'offline',
  message: availability ? t(`brokerStatus.${availability.status}Detail`) : '',
  details: {
    usb: availability?.usb ? t(`usb.${availability.usb}`) : t('usb.unknown'),
    statusLabel: availability ? t(`brokerStatus.${availability.status}`) : ''
  }
})

const noApplications: CastingApplication[] = []

export const ExternalAdbPageClient = ({
  availability,
  container: containerSource,
  policy,
  trustPolicy,
  rememberedDevices,
  owners,
  sessions: sessionsSource,
  loading = false
}: {
  container?: Streamed<ServiceContainer | undefined>
  availability?: ExternalDeviceAvailability
  policy?: ExternalTcpPolicy
  trustPolicy?: ExternalDeviceTrustPolicy
  /** Remembered devices of every account; `null` when the orchestrator could not list them. */
  rememberedDevices?: ExternalDevice[] | null
  owners: Array<{ id: string; name: string }>
  /** Null when they could not be read. */
  sessions?: Streamed<DisplaySidecarSession[] | null>
  loading?: boolean
}) => {
  const t = useTranslations('settingsCasting.externalAdb')
  const pageName = useTranslations('shell.navigation.pages')
  const [refreshKey, setRefreshKey] = useState(0)
  const { data: container, current: containerKnown } = useStreamed(containerSource)
  const containerLoading = containerSource !== undefined && !containerKnown && !container
  const { data: sessions } = useStreamed(sessionsSource)
  const readHealth = useCallback(async () => asHealth(t, await readExternalBrokerAvailabilityAction()), [t])
  const { isRefreshing: refreshingPage, refresh: refreshPage } = useRouterRefresh()
  const { refreshResult, complete: onRefreshComplete } = useRefreshResult()
  const controller = useCastingSidecarController({
    initialHealth: asHealth(t, availability),
    initialSessions: sessions === null ? [] : sessions,
    applications: noApplications,
    provider: 'external',
    readHealth,
    refreshKey,
    onRefreshComplete
  })
  const { usb, statusLabel } = controller.health.details ?? {}
  const refreshing = refreshingPage || controller.busy === 'refresh'
  const refresh = () => {
    setRefreshKey(current => current + 1)
    refreshPage()
  }
  const sessionsUnread = !loading && sessions === null && !controller.sessions.length
  const devicesUnread = !loading && rememberedDevices === null
  let unread: 'both' | 'sessions' | 'devices' | null = null
  if (sessionsUnread) unread = 'sessions'
  if (devicesUnread) unread = sessionsUnread ? 'both' : 'devices'
  const brokerLabel = typeof statusLabel === 'string' ? statusLabel : undefined

  return (
    <ServiceDetailLayout
      page='/admin/android/external-devices'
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
          isRefreshing={refreshing}
          onRefresh={refresh}
        />
      }
    >
      {unread ? (
        <Notice
          tone='warning'
          title={t(`unread.${unread}`)}
          retry={{ onRetry: refresh, pending: refreshing }}
        />
      ) : null}
      <SettingsSections>
        <ServiceSummarySection
          title={t('broker.sectionTitle')}
          description={t('broker.description')}
          loading={loading}
          facts={[
            ...(container && !refreshingPage ? [serviceContainerField(container, t('broker.container'))] : []),
            ...(containerLoading ? [{ label: t('broker.container'), value: <Skeleton className='h-4 w-40' /> }] : []),
            { label: t('broker.status'), value: brokerLabel },
            { label: t('broker.usbEnrollment'), value: typeof usb === 'string' ? usb : t('usb.unknown') }
          ]}
          headerActions={
            loading || !container || refreshingPage ? undefined : (
              <ServiceConnectionLinks
                containerId={container.id}
                serviceName={t('broker.serviceName')}
                showContainerLink={false}
              />
            )
          }
        />
        <RelatedSettingsSection
          title={t('related.title')}
          description={t('related.description')}
          pages={[
            { href: pagePath('/machines'), label: t('related.devices'), description: t('related.devicesDescription') },
            {
              href: pagePath('/admin/android/viewer'),
              label: pageName('viewer'),
              description: t('related.viewerDefaultsDescription')
            }
          ]}
        />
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
      </SettingsSections>
      {loading || controller.sessionsLoading || controller.health.ok || controller.sessions.length ? (
        <CastingSessionsSection
          loading={loading || controller.sessionsLoading}
          controller={controller}
          applications={noApplications}
          owners={owners}
          emptyDescription={t('sessionsEmptyDescription')}
        />
      ) : null}
    </ServiceDetailLayout>
  )
}

export const ExternalAdbPageLoading = () => (
  <ExternalAdbPageClient
    loading
    owners={[]}
  />
)
