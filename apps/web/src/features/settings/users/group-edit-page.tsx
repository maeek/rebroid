'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { updateUserGroupAction } from '@/server/users/actions/update-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { countPermissionChanges } from '@/shared/permissions/access-levels'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { StateView } from '@/shared/ui/state-view'
import { AccessEditorLayout } from './components/access-editor-layout'
import { CopyPermissionsButton } from './components/copy-permissions-button'
import { AdministratorPermissions } from './components/effective-permissions'
import { GroupDetailsSections } from './components/identity-fields'
import { PermissionAreas } from './components/permission-areas'
import { PermissionReviewDialog } from './components/permission-review-dialog'
import { QuotaFields } from './components/quota-fields'
import { buildGroupUpdateInput, countGroupChanges, toGroupDraft } from './group-edit-page-model'
import type { UserGroup } from '@/shared/contracts/auth-user'

export const GroupEditPage = ({ group, memberCount }: { group: UserGroup; memberCount: number }) => {
  const t = useTranslations('settingsUsers')
  const router = useRouter()
  const form = useSavedDraft({
    saved: group,
    toDraft: toGroupDraft,
    countChanges: countGroupChanges,
    save: async draft => {
      const saved = unwrapActionResult(await updateUserGroupAction(group.id, buildGroupUpdateInput(draft)))
      router.refresh()
      return saved
    },
    failed: t('groupEditor.saveFailed')
  })
  const { draft, saved, change, disabled } = form
  const isAdministrators = group.id === administratorsGroupId
  const [reviewing, setReviewing] = useState(false)
  const permissionsChange = countPermissionChanges(saved.permissions, draft.permissions) > 0
  const resourceLimits = useResourceLimitBounds(true)

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <EditorPage className='gap-2'>
        <CompactPageHeader
          page='/admin/security/groups/[id]'
          resource={group.name}
          inlineActions
          title={draft.name || group.name}
          description={t('groupEditor.description')}
        />
        <PageContent>
          <fieldset
            disabled={disabled}
            className='min-w-0'
            aria-busy={disabled}
          >
            <AccessEditorLayout
              identity={
                <GroupDetailsSections
                  disabled={disabled}
                  draft={draft}
                  onChange={change}
                />
              }
              permissions={
                isAdministrators ? (
                  <AdministratorPermissions />
                ) : (
                  <PermissionAreas
                    permissions={draft.permissions}
                    saved={saved.permissions}
                    disabled={disabled}
                    onChange={permissions => change({ permissions })}
                    actions={
                      <CopyPermissionsButton
                        currentGroupId={group.id}
                        disabled={disabled}
                        onCopy={permissions => change({ permissions })}
                      />
                    }
                  />
                )
              }
              quotasDescription={isAdministrators ? t('groupEditor.adminQuotasDescription') : undefined}
              quotas={
                isAdministrators ? (
                  <StateView
                    kind='not-applicable'
                    title={t('groupEditor.adminQuotasTitle')}
                    description={t('groupEditor.adminQuotas')}
                  />
                ) : (
                  <QuotaFields
                    quotas={draft.quotas}
                    resourceLimits={resourceLimits}
                    onChange={quotas => change({ quotas })}
                  />
                )
              }
            />
          </fieldset>
          <UnsavedChanges
            {...form.bar}
            note={t('permissionEditor.members', { count: memberCount })}
            onReview={permissionsChange ? () => setReviewing(true) : undefined}
          />
          <PermissionReviewDialog
            open={reviewing}
            onOpenChange={setReviewing}
            saved={saved.permissions}
            permissions={draft.permissions}
            memberCount={memberCount}
          />
        </PageContent>
      </EditorPage>
    </FieldChangesProvider>
  )
}
