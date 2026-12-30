'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { updateUserGroupAction } from '@/server/users/actions/update-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { administratorsGroupId, resolveEffectiveAccess } from '@/shared/permissions/effective-access'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { StateView } from '@/shared/ui/state-view'
import { AccessEditorLayout } from './components/access-editor-layout'
import { GroupDetailsSections } from './components/identity-fields'
import { PermissionEditor } from './components/permission-editor'
import { QuotaFields } from './components/quota-fields'
import { buildGroupUpdateInput, toGroupDraft } from './group-edit-page-model'
import type { UserGroup } from '@/shared/contracts/auth-user'

export const GroupEditPage = ({ group }: { group: UserGroup }) => {
  const t = useTranslations('settingsUsers')
  const router = useRouter()
  const form = useSavedDraft({
    saved: group,
    toDraft: toGroupDraft,
    save: async draft => {
      const saved = unwrapActionResult(await updateUserGroupAction(group.id, buildGroupUpdateInput(draft)))
      router.refresh()
      return saved
    },
    failed: t('groupEditor.saveFailed')
  })
  const { draft, change, disabled } = form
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
                <PermissionEditor
                  permissions={draft.permissions}
                  disabled={disabled}
                  onChange={group.id === administratorsGroupId ? undefined : permissions => change({ permissions })}
                  decisions={
                    group.id === administratorsGroupId
                      ? resolveEffectiveAccess([group], [group.id]).decisions
                      : undefined
                  }
                />
              }
              quotasDescription={
                group.id === administratorsGroupId ? t('groupEditor.adminQuotasDescription') : undefined
              }
              quotas={
                group.id === administratorsGroupId ? (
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
          <UnsavedChanges {...form.bar} />
        </PageContent>
      </EditorPage>
    </FieldChangesProvider>
  )
}
