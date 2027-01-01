'use client'

import { useTranslations } from 'next-intl'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import type { LimitedTrigger } from './run-limits'

export const triggerPages = {
  schedule: { title: 'schedules', list: '/automations/schedules', limits: '/automations/schedules/limits' },
  webhook: { title: 'webhooks', list: '/automations/webhooks', limits: '/automations/webhooks/limits' }
} as const

type TriggerSectionsProps = { trigger: LimitedTrigger; current: 'list' | 'limits' }

/** The list of a trigger and its limits. Administrators alone have both, so the list stands by itself for others. */
export const TriggerSections = (props: TriggerSectionsProps) =>
  useShellUser()?.isPlatformAdmin ? <Sections {...props} /> : null

const Sections = ({ trigger, current }: TriggerSectionsProps) => {
  const t = useTranslations('workflowLimits.sections')
  const pageNames = useTranslations('shell.navigation.pages')
  const { isFeatureEnabled } = useFeatureFlags()
  const pages = triggerPages[trigger]
  if (!isFeatureEnabled('feature.workflows')) return null
  return (
    <ResourceNavigation
      label={t(trigger)}
      items={[
        { id: 'list', label: pageNames(pages.title), href: pagePath(pages.list), current: current === 'list' },
        { id: 'limits', label: pageNames('limits'), href: pagePath(pages.limits), current: current === 'limits' }
      ]}
    />
  )
}
