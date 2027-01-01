import { isDeepStrictEqual } from 'node:util'
import 'server-only'
import { shellRules } from '@/shared/model/settings/access-rules'
import { assistantRuleIds, type AssistantRules } from '@/shared/model/settings/assistant-rules'
import { unlimitedOwnAssistants, type OwnAssistantLimits } from '@/shared/model/settings/own-assistant-limits'
import { mergeAssistantRules } from './access-rules-repository'
import { getDatabase } from './database'

/** What a stored document does not know, such as a rule of a later version, is off. */
const readDocument = (json: string): OwnAssistantLimits => {
  const { assistantRules, shell } = (JSON.parse(json) ?? {}) as { assistantRules?: unknown; shell?: unknown }
  const stored = new Map<string, unknown>(Object.entries(assistantRules ?? {}))
  return {
    assistantRules: Object.fromEntries(assistantRuleIds.map(id => [id, stored.get(id) === true])) as AssistantRules,
    shell: shellRules.find(rule => rule === shell) ?? 'off'
  }
}

/** The limits of a person for their own assistants. Null without any: the rules of the administrator hold alone. */
export const readOwnAssistantLimits = (userId: string): OwnAssistantLimits | null => {
  const row = getDatabase()
    .prepare<[string], { limits_json: string }>('SELECT limits_json FROM own_assistant_limits WHERE user_id = ?')
    .get(userId)
  return row ? readDocument(row.limits_json) : null
}

/** The single rules and the shell that somebody changed. */
export type OwnAssistantLimitsChange = { assistantRules?: Partial<AssistantRules>; shell?: OwnAssistantLimits['shell'] }

/**
 * Puts a change on top of what is stored now, as two open pages can change different rules. Limits that limit nothing
 * more are removed, so that the rules of the administrator hold alone, also those that a later version adds.
 */
export const changeOwnAssistantLimits = (userId: string, change: OwnAssistantLimitsChange) => {
  const client = getDatabase()
  return client
    .transaction(() => {
      const before = readOwnAssistantLimits(userId)
      const current = before ?? unlimitedOwnAssistants
      const after: OwnAssistantLimits = {
        assistantRules: mergeAssistantRules(current.assistantRules, change.assistantRules ?? {}),
        shell: change.shell ?? current.shell
      }
      if (isDeepStrictEqual(after, unlimitedOwnAssistants)) {
        client.prepare('DELETE FROM own_assistant_limits WHERE user_id = ?').run(userId)
        return { before, after: null }
      }
      client
        .prepare(
          `INSERT INTO own_assistant_limits (user_id, limits_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET limits_json = excluded.limits_json, updated_at = excluded.updated_at`
        )
        .run(userId, JSON.stringify(after), Date.now())
      return { before, after }
    })
    .immediate()
}
