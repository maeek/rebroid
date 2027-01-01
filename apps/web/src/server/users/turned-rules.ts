import { assistantRuleIds, type AssistantRules } from '@/shared/model/settings/assistant-rules'

/** The rules for assistants that a change turned on and off. The audit log names only these of the many. */
export const turnedRules = (before: AssistantRules, after: AssistantRules) => {
  const turned = (on: boolean) => assistantRuleIds.filter(id => after[id] === on && before[id] !== on)
  const allowed = turned(true)
  const blocked = turned(false)
  return { ...(allowed.length > 0 && { allowed }), ...(blocked.length > 0 && { blocked }) }
}
