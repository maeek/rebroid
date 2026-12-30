'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { ServiceSettingsPage } from '@/features/platform/services/service-settings-page'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { FirewallSettings } from './sections/firewall-settings'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { OptionalServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { PageRead, Streamed } from '@/shared/model/streamed'

const noApplications: FirewallPolicyApplication[] = []

export const FirewallPageClient = ({
  health,
  initialSettings,
  container,
  policies: policiesSource,
  requestId,
  loading = false
}: {
  health?: Streamed<ServiceHealth | undefined>
  initialSettings?: OptionalServiceUiSettings
  container?: Streamed<ServiceContainer | undefined>
  /** The devices with their policies, or undefined while the firewall is off. */
  policies?: Streamed<PageRead<FirewallPolicyApplication[] | undefined>>
  requestId?: string
  loading?: boolean
}) => {
  const t = useTranslations('platformFirewall.policyFailure')
  const { isRefreshing, refresh } = useRouterRefresh()
  const { isFeatureEnabled } = useFeatureFlags()
  const firewallEnabled = isFeatureEnabled('feature.firewall')
  const { data: policies } = useStreamed(policiesSource)
  const applications = policies?.ok ? policies.data : undefined
  const policiesLoading = loading || (firewallEnabled && policiesSource !== undefined && !policies)

  return (
    <ServiceSettingsPage
      serviceId='firewall'
      health={health}
      initialSettings={initialSettings}
      container={container}
      requestId={requestId}
      loading={loading}
      notice={
        policies?.ok === false ? (
          <Notice
            tone='warning'
            title={t('title')}
            description={t('description')}
            requestId={policies.failure.requestId}
            retry={{ onRetry: refresh, pending: isRefreshing }}
          />
        ) : null
      }
    >
      {policiesLoading || (firewallEnabled && applications) ? (
        <FirewallSettings
          initialApplications={applications ?? noApplications}
          loading={policiesLoading}
        />
      ) : null}
    </ServiceSettingsPage>
  )
}
