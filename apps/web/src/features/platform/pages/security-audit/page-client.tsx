'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useFormatters } from '@/lib/use-formatters'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { groupSecurityAuditChecks, securityAuditGroups } from './model/security-audit-presentation'
import { SecurityAuditCheckRow } from './ui/security-audit-check-row'
import { SecurityAuditSummary } from './ui/security-audit-summary'
import type { SecurityAudit } from '@/shared/contracts/security-audit'

const LoadingGroups = () => (
  <>
    {securityAuditGroups.map(group => (
      <Skeleton
        key={group.id}
        className='h-48 w-full rounded-panel'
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
        section={{ label: t('page.section') }}
        title={t('page.title')}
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
            <SecurityAuditSummary
              checks={audit.checks}
              checkedAt={format.dateTime(audit.checkedAt, '-')}
            />
            {groupSecurityAuditChecks(audit.checks).map(group =>
              group.checks.length > 0 ? (
                <Section
                  key={group.id}
                  surface='panel'
                  title={t(`groups.${group.id}.title`)}
                  description={t(`groups.${group.id}.description`)}
                  contentClassName='gap-0'
                >
                  <ul className='grid divide-y divide-surface-border/60'>
                    {group.checks.map(check => (
                      <SecurityAuditCheckRow
                        key={check.id}
                        check={check}
                      />
                    ))}
                  </ul>
                </Section>
              ) : null
            )}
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
