import 'server-only'
import { normalizeStoredAccountPolicy, type StoredAccountPolicy } from '@/shared/model/settings/account-policy'
import { getDatabase } from './database'

const readStoredPolicy = () => {
  const row = getDatabase().prepare('SELECT policy_json FROM account_policy WHERE id = 1').get() as
    { policy_json: string } | undefined
  return normalizeStoredAccountPolicy(row ? JSON.parse(row.policy_json) : null)
}

export const readAccountPolicy = (): StoredAccountPolicy => readStoredPolicy()

/** Replaces the policy in one transaction with a value derived from the current one. */
export const updateAccountPolicy = (update: (current: StoredAccountPolicy) => StoredAccountPolicy) => {
  const client = getDatabase()
  return client
    .transaction(() => {
      const next = normalizeStoredAccountPolicy(update(readStoredPolicy()))
      client
        .prepare(
          `INSERT INTO account_policy (id, policy_json, updated_at) VALUES (1, ?, ?)
           ON CONFLICT(id) DO UPDATE SET policy_json = excluded.policy_json, updated_at = excluded.updated_at`
        )
        .run(JSON.stringify(next), Date.now())
      return next
    })
    .immediate()
}

export const recordAccountActivity = (userId: string, now = Date.now()) =>
  getDatabase()
    .prepare(
      `INSERT INTO account_activity (user_id, last_active_at) SELECT id, ? FROM users WHERE id = ?
       ON CONFLICT(user_id) DO UPDATE SET last_active_at = MAX(last_active_at, excluded.last_active_at)`
    )
    .run(now, userId)

export const readAccountActivity = (userIds?: readonly string[]) => {
  const rows = getDatabase().prepare('SELECT user_id, last_active_at FROM account_activity').all() as {
    user_id: string
    last_active_at: number
  }[]
  const wanted = userIds ? new Set(userIds) : null
  return new Map(rows.filter(row => !wanted || wanted.has(row.user_id)).map(row => [row.user_id, row.last_active_at]))
}
