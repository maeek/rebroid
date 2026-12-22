'use client'

import type { ReactNode } from 'react'
import { IconBrandAndroid, IconBrandDocker, IconDeviceDesktop, IconServer2, IconShieldCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useFormatters } from '@/lib/use-formatters'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { groupSecurityAuditChecks, securityAuditGroups } from './model/security-audit-presentation'
import { SecurityAuditCheckRow } from './ui/security-audit-check-row'
import { SecurityAuditSummary } from './ui/security-audit-summary'
import type { SecurityAudit } from '@/shared/contracts/security-audit'

const groupIcons: Record<(typeof securityAuditGroups)[number]['id'], ReactNode> = {
  android: <IconBrandAndroid />,
  engine: <IconBrandDocker />,
  host: <IconServer2 />,
  virtualMachines: <IconDeviceDesktop />
}

const LoadingGroups = () => (
  <>
    {securityAuditGroups.map(group => (
      <Skeleton
        key={group.id}
        className='h-48 w-full rounded-frame'
      />
    ))}
  </>
)

export const SecurityAuditPageClient = ({
  audit,
  requestId,
  loading = false
}: {
  audit: SecurityAudit | null
  requestId?: string
  loading?: boolean
}) => {
  const t = useTranslations('platformSecurityAudit')
  const format = useFormatters()
  const { isRefreshing, refresh } = useRouterRefresh()

  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/admin/security/security-audit'
        description={t('page.description')}
        actions={
          <PlatformPageRefreshButton
            refreshResult={{ version: audit, succeeded: audit !== null }}
            isRefreshing={isRefreshing}
            disabled={loading}
            onRefresh={refresh}
          />
        }
      />
      <PageContent>
        <Notice
          tone='info'
          title={t('scope.title')}
          description={t('scope.description')}
        />
        {audit ? (
          <>
            <SettingsSections>
              <SettingsSection
                icon={<IconShieldCheck />}
                title={t('summary.title')}
                description={t('summary.description')}
              >
                <SecurityAuditSummary
                  checks={audit.checks}
                  checkedAt={format.dateTime(audit.checkedAt, '-')}
                />
              </SettingsSection>
              {groupSecurityAuditChecks(audit.checks).map(group =>
                group.checks.length > 0 ? (
                  <SettingsSection
                    key={group.id}
                    icon={groupIcons[group.id]}
                    title={t(`groups.${group.id}.title`)}
                    description={t(`groups.${group.id}.description`)}
                  >
                    {group.checks.map(check => (
                      <SecurityAuditCheckRow
                        key={check.id}
                        check={check}
                      />
                    ))}
                  </SettingsSection>
                ) : null
              )}
            </SettingsSections>
          </>
        ) : null}
        {loading ? <LoadingGroups /> : null}
        {!audit && !loading ? (
          <Notice
            tone='warning'
            title={t('unavailable.title')}
            description={t('unavailable.description')}
            requestId={requestId}
          />
        ) : null}
      </PageContent>
    </StandardPage>
  )
}
