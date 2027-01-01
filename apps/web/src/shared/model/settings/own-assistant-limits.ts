import { shellRules, type AccessRules } from './access-rules'
import { assistantRuleIds, type AssistantRules } from './assistant-rules'

/** What a person allows their own AI assistants at most. It only takes away from what the administrator allows. */
export type OwnAssistantLimits = Pick<AccessRules, 'assistantRules' | 'shell'>

/** What the first change starts from, which limits nothing. */
export const unlimitedOwnAssistants: OwnAssistantLimits = {
  assistantRules: Object.fromEntries(assistantRuleIds.map(id => [id, true])) as AssistantRules,
  shell: 'any'
}

/** The rules that hold for a person's assistants: each only where both allow it, and the tighter one for the shell. */
export const withinLimits = <Rules extends OwnAssistantLimits>(rules: Rules, own: OwnAssistantLimits | null): Rules => {
  if (!own) return rules
  const assistantRules = { ...rules.assistantRules }
  for (const id of assistantRuleIds) assistantRules[id] = rules.assistantRules[id] && own.assistantRules[id]
  const tighter = Math.min(shellRules.indexOf(rules.shell), shellRules.indexOf(own.shell))
  return { ...rules, assistantRules, shell: shellRules[tighter] ?? 'off' }
}
