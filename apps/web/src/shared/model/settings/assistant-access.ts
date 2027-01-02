import { shellRules, type AccessRules } from './access-rules'
import { assistantRuleIds, type AssistantRules } from './assistant-rules'

/** What an AI assistant may do. It only takes away from what the administrator allows. */
export type AssistantAccess = Pick<AccessRules, 'assistantRules' | 'shell'>

/** Everything that the administrator allows, which is stored as no access of its own. */
export const fullAssistantAccess: AssistantAccess = {
  assistantRules: Object.fromEntries(assistantRuleIds.map(id => [id, true])) as AssistantRules,
  shell: 'any'
}

/** What holds where both apply: each rule only where both allow it, and the tighter one for the shell. */
export const withinAccess = <Rules extends AssistantAccess>(rules: Rules, access: AssistantAccess | null): Rules => {
  if (!access) return rules
  const assistantRules = { ...rules.assistantRules }
  for (const id of assistantRuleIds) assistantRules[id] = rules.assistantRules[id] && access.assistantRules[id]
  const tighter = Math.min(shellRules.indexOf(rules.shell), shellRules.indexOf(access.shell))
  return { ...rules, assistantRules, shell: shellRules[tighter] ?? 'off' }
}
