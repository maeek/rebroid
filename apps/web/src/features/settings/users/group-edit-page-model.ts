import { countFieldChanges } from '@/components/ui/field-changes'
import { countPermissionChanges } from '@/shared/permissions/access-levels'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

export type GroupDraft = {
  name: string
  description: string
  permissions: PermissionMap
  quotas: Partial<ResourceQuota>
}

type GroupUpdateInput = Pick<GroupDraft, 'name' | 'description' | 'permissions' | 'quotas'>

export const toGroupDraft = (group: UserGroup): GroupDraft => ({
  name: group.name,
  description: group.description,
  permissions: group.permissions,
  quotas: group.quotas
})

export const buildGroupUpdateInput = (draft: GroupDraft): GroupUpdateInput => ({
  name: draft.name,
  description: draft.description,
  permissions: draft.permissions,
  quotas: draft.quotas
})

/** Each permission counts as a change of its own, unlike the other fields of the draft. */
export const countGroupChanges = (draft: GroupDraft, saved: UserGroup) => {
  const { permissions, ...fields } = draft
  const { permissions: savedPermissions, ...savedFields } = toGroupDraft(saved)
  return countFieldChanges(fields, savedFields) + countPermissionChanges(savedPermissions, permissions)
}
