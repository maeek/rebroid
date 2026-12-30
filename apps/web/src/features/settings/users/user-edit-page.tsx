'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { updateUserAction } from '@/server/users/actions/update-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { resolveEffectiveAccess } from '@/shared/permissions/effective-access'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { AccessEditorLayout } from './components/access-editor-layout'
import { EffectivePermissions } from './components/effective-permissions'
import { GroupMembershipDialog, GroupMembershipEditor } from './components/group-membership-editor'
import { UserAccountSections } from './components/identity-fields'
import { EffectiveQuotaFields } from './components/quota-fields'
import { buildUserUpdateInput, toUserDraft } from './user-edit-page-model'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'

export const UserEditPage = ({
  user,
  groups,
  children
}: {
  user: PublicUser
  groups: UserGroup[]
  children?: ReactNode
}) => {
  const t = useTranslations('settingsUsers')
  const router = useRouter()
  const form = useSavedDraft({
    saved: user,
    toDraft: toUserDraft,
    save: async draft => {
      const saved = unwrapActionResult(await updateUserAction(user.id, buildUserUpdateInput(draft)))
      router.refresh()
      return saved
    },
    failed: t('userEditor.saveFailed')
  })
  const { draft, change } = form
  const [avatarPending, setAvatarPending] = useState(false)
  const busy = form.disabled || avatarPending
  const effectiveAccess = useMemo(() => resolveEffectiveAccess(groups, draft.groupIds), [draft.groupIds, groups])

  const membership = {
    groups,
    selectedGroupIds: draft.groupIds,
    disabled: busy,
    onChange: (groupIds: string[]) => change({ groupIds })
  }

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <EditorPage className='gap-2'>
        <CompactPageHeader
          page='/admin/security/users/[id]'
          resource={user.username}
          inlineActions
          title={draft.name || draft.username}
          leading={
            <Avatar className='size-12 max-sm:size-10'>
              <AvatarImage src={draft.avatarDataUrl ?? ''} />
              <AvatarFallback
                style={{
                  backgroundColor: getHslColorFromCharCode(draft.name),
                  color: getHslColorFromCharCodeForeground(draft.name)
                }}
              >
                {cutText(draft.name, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          }
          description={
            <>
              {t('userEditor.description')}
              {user.passwordChangeRequired ? (
                <span className='mt-2 block text-warning sm:hidden'>{t('userEditor.passwordChangeRequired')}</span>
              ) : null}
            </>
          }
          actions={
            user.passwordChangeRequired ? (
              <Badge
                variant='warning'
                className='max-sm:hidden'
              >
                {t('userEditor.passwordChangeRequired')}
              </Badge>
            ) : null
          }
        />
        <PageContent>
          <fieldset
            disabled={busy}
            className='min-w-0'
            aria-busy={busy}
          >
            <AccessEditorLayout
              identity={
                <UserAccountSections
                  disabled={busy}
                  draft={draft}
                  onChange={change}
                  onAvatarPendingChange={setAvatarPending}
                />
              }
              access={<GroupMembershipEditor {...membership} />}
              permissionsAction={
                <GroupMembershipDialog
                  {...membership}
                  label={
                    effectiveAccess.groups.length > 0
                      ? t('membership.dialogTitle')
                      : t('permissionEditor.noGroup.action')
                  }
                />
              }
              permissions={
                <EffectivePermissions
                  access={effectiveAccess}
                  disabled={busy}
                />
              }
              quotasDescription={t('userEditor.quotasDescription')}
              quotas={<EffectiveQuotaFields quotas={effectiveAccess.quotas} />}
            />
          </fieldset>
          {children}
          <UnsavedChanges
            {...form.bar}
            saveDisabled={avatarPending}
          />
        </PageContent>
      </EditorPage>
    </FieldChangesProvider>
  )
}
