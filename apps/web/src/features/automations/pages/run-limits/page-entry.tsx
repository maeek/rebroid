import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { RunLimitsPage } from '../../automations-page/run-limits/run-limits-page'
import type { LimitedTrigger } from '../../automations-page/run-limits/run-limits'

export const RunLimitsPageEntry = async ({ trigger }: { trigger: LimitedTrigger }) => {
  const user = await getCurrentUser()
  if (!user.isPlatformAdmin) notFound()
  await requireFeature('feature.workflows')
  const { scheduleRules, webhookRules } = readAccessRules()
  return (
    <RunLimitsPage
      trigger={trigger}
      rules={trigger === 'schedule' ? scheduleRules : webhookRules}
    />
  )
}
