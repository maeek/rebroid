import 'server-only'
import { recordAuditEvent } from '@/server/audit/events'
import { readAccountActivity, readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { nowIso } from './user-model'
import { mutateUsersFile, readUsersFile } from './user-store'
import type { StoredUser } from './user-model'

const dayMs = 86_400_000

/** Accounts unused for the policy's period. Administrators are never disabled automatically. */
const inactiveAccounts = (users: readonly StoredUser[], now: number) => {
  const days = readAccountPolicy().disableInactiveAfterDays
  if (days === 0) return []
  const cutoff = now - days * dayMs
  const activity = readAccountActivity(users.map(user => user.id))
  return users.filter(user => {
    if (user.disabled || user.groupIds.includes(administratorsGroupId)) return false
    const createdAt = Date.parse(user.createdAt)
    const lastActiveAt = activity.get(user.id) ?? (Number.isFinite(createdAt) ? createdAt : now)
    return lastActiveAt <= cutoff
  })
}

/** Disables accounts that have been inactive longer than the policy allows. Returns the disabled ids. */
export const disableInactiveAccounts = async (now = Date.now(), onlyUserId?: string) => {
  const file = await readUsersFile(onlyUserId)
  const candidates = inactiveAccounts(file.users, now).map(user => user.id)
  if (!candidates.length) return []
  const disabled = await mutateUsersFile(current => {
    const stillInactive = new Set(inactiveAccounts(current.users, now).map(user => user.id))
    return current.users
      .filter(user => candidates.includes(user.id) && stillInactive.has(user.id))
      .map(user => {
        user.disabled = true
        user.sessionVersion += 1
        user.updatedAt = nowIso()
        return { id: user.id, name: user.name }
      })
  }, candidates)
  for (const user of disabled) {
    recordAuditEvent({
      actorLabel: 'System',
      category: 'auth',
      action: 'auth.account.disabled_inactive',
      resourceType: 'user',
      resourceId: user.id,
      resourceLabel: user.name,
      details: { inactiveDays: readAccountPolicy().disableInactiveAfterDays }
    })
  }
  return disabled.map(user => user.id)
}

export const isAccountInactive = (user: StoredUser, now = Date.now()) => inactiveAccounts([user], now).length > 0

const sweepIntervalMs = 60 * 60_000
const runtime = globalThis as typeof globalThis & { rebroidInactiveAccountSweep?: NodeJS.Timeout }

/** Checks for inactive accounts every hour, starting a minute after the server starts. */
export const startInactiveAccountSweep = (onError: (error: unknown) => void) => {
  if (runtime.rebroidInactiveAccountSweep) return
  const sweep = () => void disableInactiveAccounts().catch(onError)
  const first = setTimeout(sweep, 60_000)
  first.unref()
  runtime.rebroidInactiveAccountSweep = setInterval(sweep, sweepIntervalMs)
  runtime.rebroidInactiveAccountSweep.unref()
}
