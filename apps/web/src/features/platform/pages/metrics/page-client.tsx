'use client'

import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { sendBff } from '@/lib/http/bff'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { areHostPagesOn } from '@/shared/model/features/host-features'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { draftOf, MetricSettingsForm, settingsOf } from './metric-settings-form'
import type { MetricSettingsState } from '@rebroid/core/contracts/metrics'

const HostsBehind = ({ hosts }: { hosts: MetricSettingsState['hostsBehind'] }) => {
  const t = useTranslations('platformMetricSettings.behind')
  return hosts.length ? (
    <Notice
      tone='info'
      title={t('title')}
      description={
        <ul className='grid gap-1'>
          {hosts.map(({ id, name, reason }) => (
            <li key={id}>{t(reason, { name })}</li>
          ))}
        </ul>
      }
    />
  ) : null
}

export const MetricsPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: MetricSettingsState
  loading?: boolean
}) => {
  const t = useTranslations('platformMetricSettings')
  const { isFeatureEnabled } = useFeatureFlags()
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: draftOf,
    save: draft => sendBff<MetricSettingsState>('/api/bff/platform/metric-settings', settingsOf(draft), 'PATCH'),
    failed: t('page.saveFailed'),
    loading
  })
  const hasHosts = areHostPagesOn(isFeatureEnabled)

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/system/metrics'
          description={t('page.description')}
        />
        <PageContent>
          <HostsBehind hosts={form.saved.hostsBehind} />
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <MetricSettingsForm
              draft={form.draft}
              loading={loading}
              onChange={form.change}
            />
          </fieldset>
          <RelatedSettingsSection
            title={t('related.title')}
            pages={[
              {
                href: pagePath('/admin/system/alerts/rules'),
                label: t('related.alertRules'),
                description: t('related.alertRulesHelp')
              },
              ...(hasHosts
                ? [
                    {
                      href: pagePath('/admin/hosts'),
                      label: t('related.hosts'),
                      description: t('related.hostsHelp')
                    }
                  ]
                : [])
            ]}
          />
          <UnsavedChanges
            {...form.bar}
            saveDisabled={settingsOf(form.draft) === null}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
