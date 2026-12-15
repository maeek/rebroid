'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { ServiceSettingsPage } from '@/features/platform/services/service-settings-page'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { FirewallSettings } from './sections/firewall-settings'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { OptionalServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const FirewallPageClient = ({
  initialHealth,
  initialSettings,
  container,
  initialApplications,
  requestId,
  policyFailure,
  loading = false
}: {
  initialHealth?: ServiceHealth
  initialSettings?: OptionalServiceUiSettings
  container?: ServiceContainer
  initialApplications?: FirewallPolicyApplication[]
  requestId?: string
  policyFailure?: { requestId?: string }
  loading?: boolean
}) => {
  const t = useTranslations('platformFirewall.policyFailure')
  const { isFeatureEnabled } = useFeatureFlags()
  const firewallEnabled = isFeatureEnabled('feature.firewall')

  return (
    <ServiceSettingsPage
      serviceId='firewall'
      initialHealth={initialHealth}
      initialSettings={initialSettings}
      container={container}
      requestId={requestId}
      loading={loading}
    >
      {loading || (firewallEnabled && initialApplications) ? (
        <FirewallSettings
          initialApplications={initialApplications ?? []}
          loading={loading}
        />
      ) : null}
      {policyFailure ? (
        <Notice
          tone='warning'
          title={t('title')}
          description={t('description')}
          requestId={policyFailure.requestId}
        />
      ) : null}
    </ServiceSettingsPage>
  )
}
