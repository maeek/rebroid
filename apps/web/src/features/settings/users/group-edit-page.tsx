'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { countFieldChanges, FieldChangesProvider } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { updateUserGroupAction } from '@/server/users/actions/update-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { administratorsGroupId, resolveEffectiveAccess } from '@/shared/permissions/effective-access'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { StateView } from '@/shared/ui/state-view'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { AccessEditorLayout } from './components/access-editor-layout'
import { GroupDetailsSections } from './components/identity-fields'
import { PermissionEditor } from './components/permission-editor'
import { QuotaFields } from './components/quota-fields'
import { buildGroupUpdateInput, toGroupDraft, type GroupDraft } from './group-edit-page-model'
import type { UserGroup } from '@/shared/contracts/auth-user'

export const GroupEditPage = ({ group }: { group: UserGroup }) => {
  const t = useTranslations('settingsUsers')
  const failureText = useFailureText()
  const router = useRouter()
  const [draft, setDraft] = useState(() => toGroupDraft(group))
  const [savedDraft, setSavedDraft] = useState(() => toGroupDraft(group))
  const [isSaving, setIsSaving] = useState(false)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const resourceLimits = useResourceLimitBounds(true)

  const changeCount = countFieldChanges(draft, savedDraft)

  const updateDraft = (patch: Partial<GroupDraft>) => {
    setDraft(current => ({ ...current, ...patch }))
  }

  const saveGroup = async () => {
    saveFeedback.resetSaveFeedback()
    setIsSaving(true)
    try {
      const saved = unwrapActionResult(await updateUserGroupAction(group.id, buildGroupUpdateInput(draft)))
      const next = toGroupDraft(saved)
      setDraft(next)
      setSavedDraft(next)
      saveFeedback.confirmSaved(JSON.stringify(next))
      router.refresh()
    } catch (error) {
      toast({
        title: t('groupEditor.saveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <FieldChangesProvider
      value={draft}
      baseline={savedDraft}
    >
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
            disabled={isSaving}
            className='min-w-0'
            aria-busy={isSaving}
          >
            <AccessEditorLayout
              identity={
                <GroupDetailsSections
                  disabled={isSaving}
                  draft={draft}
                  onChange={updateDraft}
                />
              }
              permissions={
                <PermissionEditor
                  permissions={draft.permissions}
                  disabled={isSaving}
                  onChange={
                    group.id === administratorsGroupId ? undefined : permissions => updateDraft({ permissions })
                  }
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
                    onChange={quotas => updateDraft({ quotas })}
                  />
                )
              }
            />
          </fieldset>
          <UnsavedChangesBar
            changeCount={changeCount}
            saving={isSaving}
            saved={saveFeedback.saved}
            onSave={() => void saveGroup()}
            onDiscard={() => setDraft(savedDraft)}
          />
        </PageContent>
      </EditorPage>
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={() => setDraft(savedDraft)}
      />
    </FieldChangesProvider>
  )
}
