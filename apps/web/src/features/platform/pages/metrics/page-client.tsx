'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { sendBff } from '@/lib/http/bff'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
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
  const [saved, setSaved] = useState(initialSettings)
  const [draft, setDraft] = useState(() => draftOf(initialSettings))
  const { run, pending: saving } = useAction()
  const baseline = draftOf(saved)
  const changes = (Object.keys(draft) as (keyof typeof draft)[]).filter(name => draft[name] !== baseline[name])
  const settings = settingsOf(draft)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const hasHosts = isFeatureEnabled('feature.docker') || isFeatureEnabled('feature.virtual-machines')

  const save = () =>
    run(
      async () => {
        saveFeedback.resetSaveFeedback()
        const answer = await sendBff<MetricSettingsState>('/api/bff/platform/metric-settings', settings, 'PATCH')
        const next = draftOf(answer)
        setSaved(answer)
        setDraft(next)
        saveFeedback.confirmSaved(JSON.stringify(next))
      },
      { failed: t('page.saveFailed') }
    )

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : baseline}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/system/metrics'
          description={t('page.description')}
        />
        <PageContent>
          <HostsBehind hosts={saved.hostsBehind} />
          <fieldset
            disabled={loading || saving}
            className='min-w-0'
          >
            <MetricSettingsForm
              draft={draft}
              loading={loading}
              onChange={change => setDraft(current => ({ ...current, ...change }))}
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
            changeCount={loading ? 0 : changes.length}
            saveDisabled={settings === null}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={() => setDraft(baseline)}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
