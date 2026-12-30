import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { administratorsGroupId, isBuiltInGroup } from '@/shared/permissions/effective-access'
import { defaultUserPermissions } from '@/shared/permissions/permissions'
import { nowIso, validateGroupPolicy } from './user-model'
import { mutateAdministratorUsersFile, settleEachInDirectory, type DirectoryMutation } from './user-store'
import type { UsersFile } from './user-model'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

/** Answers with the permissions before the change too, for the audit log. */
const updateGroup = async (
  id: string,
  input: Partial<Omit<UserGroup, 'id' | 'createdAt' | 'updatedAt' | 'quotas'>> & {
    quotas?: Partial<ResourceQuota>
  },
  administrator: DirectoryMutation
) => {
  const { value, viewerRevocation } = await mutateAdministratorUsersFile(administrator, file => {
    const group = file.groups.find(item => item.id === id)
    if (!group)
      throw new PublicActionError('Group not found.', {
        messageKey: 'errors.accounts.groupNotFound',
        code: 'not_found',
        status: 404
      })
    const previousPermissions = group.permissions
    if (id !== administratorsGroupId) {
      Object.assign(group, validateGroupPolicy(input.permissions ?? group.permissions, input.quotas ?? group.quotas))
    }
    if (input.name !== undefined) group.name = input.name.trim() || group.name
    if (input.description !== undefined) group.description = input.description.trim()
    group.updatedAt = nowIso()
    // Viewer capabilities come from permissions. Names, descriptions and quotas leave open viewers valid.
    const affectedOwners = isDeepStrictEqual(previousPermissions, group.permissions)
      ? []
      : file.users.filter(user => user.groupIds.includes(id)).map(user => user.id)
    return { value: { group, previousPermissions }, affectedOwners }
  })
  return { value: value.group, previousPermissions: value.previousPermissions, viewerRevocation }
}

/** Removes one group from `file`. Every refusal is thrown before the group is removed. */
const deleteGroupIn = (file: UsersFile, id: string) => {
  if (isBuiltInGroup(id)) {
    throw new PublicActionError('Built-in groups cannot be deleted.', {
      messageKey: 'errors.accounts.builtInGroup',
      code: 'conflict',
      status: 409
    })
  }
  const group = file.groups.find(item => item.id === id)
  if (!group)
    throw new PublicActionError('Group not found.', {
      messageKey: 'errors.accounts.groupNotFound',
      code: 'not_found',
      status: 404
    })
  file.groups = file.groups.filter(item => item.id !== id)
  const affectedOwners: string[] = []
  for (const user of file.users) {
    if (!user.groupIds.includes(id)) continue
    affectedOwners.push(user.id)
    user.groupIds = user.groupIds.filter(groupId => groupId !== id)
    user.updatedAt = nowIso()
  }
  return { value: group, affectedOwners }
}

const deleteGroup = (id: string, administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, file => deleteGroupIn(file, id))

/** Deletes several groups in one write. Each id reports its own outcome. */
const deleteGroups = (ids: readonly string[], administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, file => settleEachInDirectory(ids, id => deleteGroupIn(file, id)))

const createGroup = async (
  input: {
    name: string
    description?: string
    permissions?: PermissionMap
    quotas?: Partial<ResourceQuota>
  },
  administrator: DirectoryMutation
) => {
  const { value } = await mutateAdministratorUsersFile(administrator, file => {
    const name = input.name.trim()
    if (!name)
      throw new PublicActionError('Group name is required.', {
        messageKey: 'errors.accounts.groupNameRequired',
        code: 'validation',
        status: 422
      })
    const now = nowIso()
    const group: UserGroup = {
      id: randomUUID(),
      name,
      description: input.description?.trim() ?? '',
      ...validateGroupPolicy(input.permissions ?? defaultUserPermissions, input.quotas ?? {}),
      createdAt: now,
      updatedAt: now
    }
    file.groups.push(group)
    return { value: group }
  })
  return value
}

export const userGroupService = { createGroup, deleteGroup, deleteGroups, updateGroup }
