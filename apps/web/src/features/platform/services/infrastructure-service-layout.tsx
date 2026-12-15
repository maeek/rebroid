import type { ComponentProps, ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import type { ServiceContainer } from '@/shared/contracts/diagnostics'

export const InfrastructureServiceLayout = ({
  serviceId,
  actions,
  health,
  healthNotice,
  limits,
  diagnostics,
  apiUrl,
  container,
  connectionStatus,
  loading = false
}: {
  serviceId: 'orchestrator' | 'docker'
  actions: ReactNode
  health?: ComponentProps<typeof ServiceDetailLayout>['health']
  healthNotice?: ComponentProps<typeof ServiceDetailLayout>['healthNotice']
  limits?: ReactNode
  diagnostics?: ReactNode
  apiUrl?: string
  container?: ServiceContainer
  connectionStatus?: ReactNode
  loading?: boolean
}) => {
  const t = useTranslations('platformServices')
  const orchestratorRelatedLinks = [
    { href: '/runtime/docker', label: t('orchestrator.relatedDocker') },
    { href: '/platform/runtime', label: t('orchestrator.relatedAndroid') }
  ]
  return (
    <ServiceDetailLayout
      title={serviceId === 'docker' ? t('docker.title') : t('orchestrator.title')}
      navigation={
        serviceId === 'docker'
          ? { section: { label: t('docker.title') }, breadcrumbLabel: t('docker.breadcrumb') }
          : undefined
      }
      refresh={actions}
      health={health}
      healthNotice={healthNotice}
      loading={loading}
    >
      {serviceId === 'docker' ? (
        (diagnostics ?? limits)
      ) : (
        <Section
          surface='panel'
          title={t('connection.title')}
          description={t('orchestrator.connectionDescription')}
          contentClassName='gap-6'
        >
          <DetailFields
            loading={loading}
            fields={[
              { label: t('orchestrator.apiUrl'), value: apiUrl, code: true, copyValue: apiUrl, fullWidth: !container },
              ...(container ? [serviceContainerField(container)] : [])
            ]}
          />
          <ServiceConnectionLinks
            containerId={loading ? undefined : container?.id}
            showContainerLink={false}
            relatedLinks={orchestratorRelatedLinks}
          />
          {connectionStatus}
        </Section>
      )}
    </ServiceDetailLayout>
  )
}
