import type { ComponentProps, ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import type { ServiceContainer } from '@/shared/contracts/diagnostics'

export const InfrastructureServiceLayout = ({
  serviceId,
  actions,
  health,
  healthNotice,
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
  diagnostics?: ReactNode
  apiUrl?: string
  container?: ServiceContainer
  connectionStatus?: ReactNode
  loading?: boolean
}) => {
  const t = useTranslations('platformServices')
  const relatedPages = [
    {
      href: pagePath('/admin/docker'),
      label: t('orchestrator.relatedDocker'),
      description: t('orchestrator.relatedDockerDescription')
    },
    {
      href: pagePath('/admin/android/defaults'),
      label: t('orchestrator.relatedAndroid'),
      description: t('orchestrator.relatedAndroidDescription')
    }
  ]
  return (
    <ServiceDetailLayout
      page={serviceId === 'docker' ? '/admin/docker' : '/admin/system/health/orchestrator'}
      refresh={actions}
      health={health}
      healthNotice={healthNotice}
      loading={loading}
    >
      {serviceId === 'docker' ? (
        diagnostics
      ) : (
        <SettingsSections>
          <ServiceSummarySection
            title={t('service.title')}
            description={t('service.description')}
            // Only the state of the service waits. Its address is known on the server at once.
            loading={!apiUrl && loading}
            facts={[
              ...(container ? [serviceContainerField(container, t('service.container'))] : []),
              { label: t('orchestrator.apiUrl'), value: apiUrl, code: true, copyValue: apiUrl }
            ]}
            headerActions={
              loading || !container ? undefined : (
                <ServiceConnectionLinks
                  containerId={container.id}
                  showContainerLink={false}
                />
              )
            }
            notice={connectionStatus}
          />
          <RelatedSettingsSection
            title={t('orchestrator.relatedTitle')}
            description={t('orchestrator.relatedDescription')}
            pages={relatedPages}
          />
        </SettingsSections>
      )}
    </ServiceDetailLayout>
  )
}
