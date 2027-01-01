import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { beyondLimits, neverFromWebhook } from '@/shared/model/settings/run-rules'
import { wordsOfRule } from './rule-words'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { RunOrigin } from '@rebroid/core/automation/management/act-contract'

/**
 * Holds the management steps of a run to what the administrator allows for what started it. A person could do by hand
 * what a workflow does that they start, so that has no limit.
 */
export const assertWithinRunLimits = (trigger: RunOrigin['trigger'], needed: readonly AssistantRuleId[]) => {
  if (trigger !== 'schedule' && trigger !== 'webhook') return
  const rule = beyondLimits(readAccessRules(), trigger, needed)
  if (!rule) return
  const what = wordsOfRule(rule)
  if (trigger === 'webhook' && neverFromWebhook(rule))
    throw forbiddenError(`Workflows that a webhook starts can never ${what}.`)
  const [runs, place] =
    trigger === 'schedule'
      ? ['scheduled workflows', 'Automations → Schedules → Limits']
      : ['workflows that a webhook starts', 'Automations → Webhooks → Limits']
  throw forbiddenError(`The administrator does not let ${runs} ${what}. Administrators change this under ${place}.`)
}
