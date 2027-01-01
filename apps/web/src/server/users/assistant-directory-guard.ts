import { isDeepStrictEqual } from 'node:util'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import type { StoredUser, UsersFile } from '@/server/auth/user-model'

type Who = 'AI assistants' | 'Workflows'

const refuse = (who: Who, what: string): never => {
  throw forbiddenError(`${who} cannot ${what}. An administrator does this in the console.`)
}

const isAdministrator = (user: StoredUser | undefined) => Boolean(user?.groupIds.includes(administratorsGroupId))

const byId = ({ users }: UsersFile) => new Map(users.map(user => [user.id, user]))

/** Refuses each change of an administrator, and each new one. */
export const assertSameAdministrators = (who: Who, before: UsersFile, after: UsersFile) => {
  const earlier = byId(before)
  const later = byId(after)
  if (before.users.some(user => isAdministrator(user) && !isDeepStrictEqual(user, later.get(user.id))))
    refuse(who, 'change, disable or delete an administrator')
  if (after.users.some(user => isAdministrator(user) && !isAdministrator(earlier.get(user.id))))
    refuse(who, 'make an account an administrator')
}

/**
 * Refuses what would give an assistant, or anyone through it, more than an administrator gave them: a way into an
 * existing account, a new administrator, or other rights for the person it works for. It compares the accounts before
 * and after a change, so that it covers every kind of change in the same turn of the queue that saves it.
 */
export const assertAssistantDirectoryChange = (ownerUserId: string, before: UsersFile, after: UsersFile) => {
  const who = 'AI assistants'
  const later = byId(after)
  const own = before.users.find(user => user.id === ownerUserId)
  if (!isDeepStrictEqual(own, later.get(ownerUserId))) refuse(who, 'change, disable or delete an administrator')
  assertSameAdministrators(who, before, after)
  for (const { id, passwordHash } of before.users) {
    const changed = later.get(id)
    if (changed && changed.passwordHash !== passwordHash) refuse(who, 'set the password of an existing account')
  }

  const ownGroups = new Set(own?.groupIds)
  const groups = new Map(after.groups.map(group => [group.id, group]))
  if (before.groups.some(group => ownGroups.has(group.id) && !isDeepStrictEqual(group, groups.get(group.id))))
    refuse(who, 'change or delete a group that its own account is in')
}
