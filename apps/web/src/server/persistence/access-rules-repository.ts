import 'server-only'
import { normalizeAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { assistantAreas, withAssistantRule, type AssistantRules } from '@/shared/model/settings/assistant-rules'
import { withoutWebhookBans } from '@/shared/model/settings/run-rules'
import { getDatabase } from './database'

export const readAccessRules = (): AccessRules => {
  const row = getDatabase()
    .prepare<[], { rules_json: string }>('SELECT rules_json FROM access_rules WHERE id = 1')
    .get()
  return normalizeAccessRules(row ? JSON.parse(row.rules_json) : null)
}

export const writeAccessRules = (rules: AccessRules) => {
  getDatabase()
    .prepare(
      `INSERT INTO access_rules (id, rules_json, updated_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET rules_json = excluded.rules_json, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(rules), Date.now())
}

type RuleFields = 'assistantRules' | 'scheduleRules' | 'webhookRules'

/** The fields and single rules that somebody changed. */
export type AccessRulesChange = Partial<Omit<AccessRules, RuleFields>> &
  Partial<Record<RuleFields, Partial<AssistantRules>>>

/** Without the first rule of an area its others are off, also when two pages changed them at the same time. */
export const mergeAssistantRules = (current: AssistantRules, changed: Partial<AssistantRules>) =>
  assistantAreas.reduce<AssistantRules>(
    (merged, { rules: [first] }) => (merged[first.id] ? merged : withAssistantRule(merged, first.id, false)),
    { ...current, ...changed }
  )

/** Puts a change on top of what is stored now, so that it undoes nothing that somebody else saved since. */
export const changeAccessRules = ({
  assistantRules = {},
  scheduleRules = {},
  webhookRules = {},
  ...fields
}: AccessRulesChange) =>
  getDatabase()
    .transaction(() => {
      const before = readAccessRules()
      const after: AccessRules = {
        ...before,
        ...fields,
        assistantRules: mergeAssistantRules(before.assistantRules, assistantRules),
        scheduleRules: mergeAssistantRules(before.scheduleRules, scheduleRules),
        webhookRules: withoutWebhookBans(mergeAssistantRules(before.webhookRules, webhookRules))
      }
      writeAccessRules(after)
      return { before, after }
    })
    .immediate()
