'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { updateUserGroupAction } from '@/server/users/actions/update-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { countPermissionChanges } from '@/shared/permissions/access-levels'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { CopyPermissionsButton } from '../../../components/copy-permissions-button'
import { AdministratorPermissions } from '../../../components/effective-permissions'
import { PermissionAreas } from '../../../components/permission-areas'
import { PermissionReviewDialog } from '../../../components/permission-review-dialog'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

type PermissionsDraft = { permissions: PermissionMap }

const toPermissionsDraft = ({ permissions }: PermissionsDraft): PermissionsDraft => ({ permissions })

export const GroupPermissionsSection = ({ group, memberCount }: { group?: UserGroup; memberCount: number }) => {
  const t = useTranslations('settingsUsers.group')
  const tEditor = useTranslations('settingsUsers.permissionEditor')
  const router = useRouter()
  const [reviewing, setReviewing] = useState(false)
  const form = useSavedDraft<PermissionsDraft, PermissionsDraft>({
    saved: { permissions: group?.permissions ?? {} },
    toDraft: toPermissionsDraft,
    countChanges: (draft, saved) => countPermissionChanges(saved.permissions, draft.permissions),
    save: async (draft, saved) => {
      if (!group) return saved
      const updated = unwrapActionResult(await updateUserGroupAction(group.id, draft))
      router.refresh()
      return toPermissionsDraft(updated)
    },
    failed: t('saveFailed'),
    loading: !group
  })
  const { draft, saved, disabled } = form
  const change = (permissions: PermissionMap) => form.change({ permissions })

  return (
    <>
      <Section
        surface='plain'
        title={t('permissions.title')}
        description={t('permissions.description')}
      >
        {group?.id === administratorsGroupId ? (
          <AdministratorPermissions />
        ) : (
          <PermissionAreas
            permissions={draft.permissions}
            saved={saved.permissions}
            disabled={disabled}
            loading={!group}
            onChange={change}
            actions={
              <CopyPermissionsButton
                currentGroupId={group?.id}
                disabled={disabled}
                onCopy={change}
              />
            }
          />
        )}
      </Section>
      <UnsavedChanges
        {...form.bar}
        note={tEditor('members', { count: memberCount })}
        onReview={() => setReviewing(true)}
      />
      <PermissionReviewDialog
        open={reviewing}
        onOpenChange={setReviewing}
        saved={saved.permissions}
        permissions={draft.permissions}
        memberCount={memberCount}
      />
    </>
  )
}
