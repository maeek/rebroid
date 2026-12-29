import 'server-only'
import { normalizeAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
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
