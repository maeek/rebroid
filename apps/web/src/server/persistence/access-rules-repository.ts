import 'server-only'
import { normalizeAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { assistantAreas, withAssistantRule, type AssistantRules } from '@/shared/model/settings/assistant-rules'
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

/** The fields and single rules for assistants that somebody changed. */
export type AccessRulesChange = Partial<Omit<AccessRules, 'assistantRules'>> & {
  assistantRules?: Partial<AssistantRules>
}

/** Without the first rule of an area its others are off, also when two administrators changed them at the same time. */
const mergeAssistantRules = (current: AssistantRules, changed: Partial<AssistantRules>) =>
  assistantAreas.reduce<AssistantRules>(
    (merged, { rules: [first] }) => (merged[first.id] ? merged : withAssistantRule(merged, first.id, false)),
    { ...current, ...changed }
  )

/** Puts a change on top of what is stored now, so that it undoes nothing that somebody else saved since. */
export const changeAccessRules = ({ assistantRules = {}, ...fields }: AccessRulesChange) =>
  getDatabase()
    .transaction(() => {
      const before = readAccessRules()
      const after = { ...before, ...fields, assistantRules: mergeAssistantRules(before.assistantRules, assistantRules) }
      writeAccessRules(after)
      return { before, after }
    })
    .immediate()
