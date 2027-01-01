'use client'

import { useTranslations } from 'next-intl'
import { defaultRunLimits } from '@/shared/model/settings/run-rules'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RunLimits, type LimitedTrigger } from './run-limits'
import { triggerPages, TriggerSections } from './trigger-sections'
import type { AssistantRules } from '@/shared/model/settings/assistant-rules'

/** Automations → Schedules or Webhooks → Limits. */
export const RunLimitsPage = ({
  trigger,
  rules,
  loading = false
}: {
  trigger: LimitedTrigger
  rules: AssistantRules
  loading?: boolean
}) => {
  const pageNames = useTranslations('shell.navigation.pages')
  const t = useTranslations()
  const { title, limits } = triggerPages[trigger]
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page={limits}
        title={pageNames(title)}
        description={t(
          trigger === 'schedule' ? 'automationTriggers.page.description' : 'automationPages.webhooks.list.description'
        )}
      />
      <PageContent>
        <TriggerSections
          trigger={trigger}
          current='limits'
        />
        <RunLimits
          trigger={trigger}
          rules={rules}
          loading={loading}
        />
      </PageContent>
    </StandardPage>
  )
}

export const ScheduleLimitsLoading = () => (
  <RunLimitsPage
    trigger='schedule'
    rules={defaultRunLimits.scheduleRules}
    loading
  />
)

export const WebhookLimitsLoading = () => (
  <RunLimitsPage
    trigger='webhook'
    rules={defaultRunLimits.webhookRules}
    loading
  />
)
