import { readUsersFile } from '@/server/auth/user-store'
import { readUserDisplayNames } from '@/server/persistence/users-repository'

type OwnerLookupUser = {
  isPlatformAdmin: boolean
}

const displayName = (owner: { name: string; username: string }) => owner.name || owner.username

export const listOwnerLabels = async () =>
  (await readUsersFile()).users.map(owner => ({ id: owner.id, name: displayName(owner) }))

export const getApplicationOwnerDisplayName = async (user: OwnerLookupUser, id?: string | null) => {
  if (!user.isPlatformAdmin) return id || null
  // The admin detail page validates the directory even when the device has no owner.
  const { users } = await readUsersFile()
  if (!id) return null
  const owner = users.find(account => account.id === id)
  return owner ? displayName(owner) : id
}

export const getVisibleOwnerDisplayNames = (user: OwnerLookupUser, ownerIds: readonly string[]) =>
  user.isPlatformAdmin ? readUserDisplayNames(ownerIds) : new Map<string, string>()

export const getOwnerDisplayName = (ownerNames: Map<string, string>, ownerUserId?: string | null) =>
  ownerUserId ? (ownerNames.get(ownerUserId) ?? ownerUserId) : null
