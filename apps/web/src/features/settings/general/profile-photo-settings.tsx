'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { MutationButton } from '@/components/ui/mutation-button'
import { UserAvatarInput } from '@/features/settings/general/user-avatar-input'
import { updateCurrentProfileAction } from '@/server/users/actions/update-current-profile-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'

export const ProfilePhotoSettings = ({
  name,
  avatar,
  onSaved,
  editable = true,
  loading = false
}: {
  name: string
  avatar: string | null
  onSaved: () => void
  /** False when the account policy leaves profile photos to administrators. */
  editable?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsGeneral')
  const [preparing, setPreparing] = useState(false)
  const form = useSavedDraft({
    saved: avatar,
    toDraft: avatarDataUrl => ({ avatarDataUrl }),
    save: async draft => {
      const user = unwrapActionResult(await updateCurrentProfileAction(draft))
      onSaved()
      return user.avatarDataUrl
    },
    failed: t('profile.saveFailed'),
    loading
  })
  const { bar } = form
  const dirty = bar.changeCount > 0
  const busy = form.disabled || preparing

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <SettingsSection title={t('profile.title')}>
        <UserAvatarInput
          field='avatarDataUrl'
          name={name}
          avatar={form.draft.avatarDataUrl}
          description={editable ? undefined : t('profile.managedByAdministrator')}
          disabled={busy || !editable}
          onChange={avatarDataUrl => form.change({ avatarDataUrl })}
          onPendingChange={setPreparing}
        />
        {editable && (dirty || bar.saving || bar.saved) ? (
          <SettingsBlock className='flex flex-wrap items-center justify-end gap-2'>
            <Button
              type='button'
              variant='ghost'
              disabled={!dirty || busy}
              onClick={bar.onDiscard}
            >
              {t('profile.discard')}
            </Button>
            <MutationButton
              type='button'
              disabled={!dirty || preparing}
              pending={bar.saving}
              animate
              pendingLabel={t('profile.saving')}
              success={bar.saved}
              onClick={bar.onSave}
            >
              {t('profile.save')}
            </MutationButton>
          </SettingsBlock>
        ) : null}
      </SettingsSection>
      <UnsavedChangesGuard
        dirty={dirty}
        onDiscard={bar.onDiscard}
      />
    </FieldChangesProvider>
  )
}
