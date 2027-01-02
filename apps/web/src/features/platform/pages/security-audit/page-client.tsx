'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamedPage } from '@/hooks/use-streamed'
import { useFormatters } from '@/lib/use-formatters'
import { worstSecurityAuditChecks } from '@/shared/model/platform/security-audit-score'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsBlock, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { groupSecurityAuditChecks, securityAuditGroups } from './model/security-audit-presentation'
import { SecurityAuditCheckRow } from './ui/security-audit-check-row'
import { SecurityAuditSummary } from './ui/security-audit-summary'
import type { SecurityAudit } from '@/shared/contracts/security-audit'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/** How the result is made, and what it leaves out. */
const SummaryDescription = () => {
  const t = useTranslations('platformSecurityAudit')
  return (
    <>
      {t('summary.description')} {t('scope')}
    </>
  )
}

/** Every check by its name, so only the results are still to come. */
const WaitingSections = () => {
  const t = useTranslations('platformSecurityAudit')
  return (
    <SettingsSections>
      <SettingsSection
        title={t('summary.title')}
        description={<SummaryDescription />}
      >
        <SettingsBlock className='grid grid-cols-1 gap-3'>
          <Skeleton className='h-8 w-40' />
          <Skeleton className='h-3 w-full rounded-full' />
          <Skeleton className='h-4 w-72 max-w-full' />
          <Skeleton className='h-4 w-48' />
        </SettingsBlock>
      </SettingsSection>
      {securityAuditGroups.map(group => (
        <SettingsSection
          key={group.id}
          title={t(`groups.${group.id}.title`)}
          description={t(`groups.${group.id}.description`)}
        >
          {group.checks.map(id => (
            <SettingsBlock
              key={id}
              className='grid grid-cols-1 gap-2'
            >
              <div className='flex min-w-0 items-start justify-between gap-2'>
                <h3 className='min-w-0 text-sm font-medium wrap-anywhere'>{t(`checks.${id}.title`)}</h3>
                <Skeleton className='h-4 w-20' />
              </div>
              <Skeleton className='h-4 w-80 max-w-full' />
            </SettingsBlock>
          ))}
        </SettingsSection>
      ))}
    </SettingsSections>
  )
}

export const SecurityAuditPageClient = ({
  source
}: {
  /** The audit that runs now. Without it the page is loading. The last result stays, with its time, until it ends. */
  source?: Streamed<PageRead<SecurityAudit>>
}) => {
  const { data: audit, current, failure } = useStreamedPage(source, '/admin/security/security-audit', '')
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
            refreshResult={{ version: audit, succeeded: audit !== undefined }}
            isRefreshing={isRefreshing || (audit !== undefined && !current)}
            disabled={!audit && !failure}
            onRefresh={refresh}
          />
        }
      />
      <PageContent>
        {failure ? (
          <Notice
            tone='warning'
            title={t('unavailable.title')}
            description={t('unavailable.description')}
            requestId={failure.requestId}
            retry={{ onRetry: refresh, pending: isRefreshing }}
          />
        ) : null}
        {audit ? (
          <SettingsSections>
            <SettingsSection
              title={t('summary.title')}
              description={<SummaryDescription />}
            >
              <SecurityAuditSummary
                checks={worstSecurityAuditChecks(audit)}
                checkedAt={format.dateTime(audit.checkedAt, '-')}
              />
            </SettingsSection>
            {groupSecurityAuditChecks(audit.checks).map(group =>
              group.checks.length > 0 ? (
                <SettingsSection
                  key={group.id}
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
            {audit.hosts.map(host => (
              <SettingsSection
                key={host.id}
                title={host.name}
                description={t('otherHost.description')}
              >
                {host.checks ? (
                  host.checks.map(check => (
                    <SecurityAuditCheckRow
                      key={check.id}
                      check={check}
                    />
                  ))
                ) : (
                  <SettingsBlock className='text-sm text-foreground-muted'>{t('otherHost.away')}</SettingsBlock>
                )}
              </SettingsSection>
            ))}
          </SettingsSections>
        ) : null}
        {audit || failure ? null : <WaitingSections />}
      </PageContent>
    </StandardPage>
  )
}
