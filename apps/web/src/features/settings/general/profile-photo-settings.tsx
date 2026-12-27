'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { MutationButton } from '@/components/ui/mutation-button'
import { UserAvatarInput } from '@/features/settings/general/user-avatar-input'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { updateCurrentProfileAction } from '@/server/users/actions/update-current-profile-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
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
  const [savedAvatar, setSavedAvatar] = useState(avatar)
  const [draftAvatar, setDraftAvatar] = useState(avatar)
  const [preparing, setPreparing] = useState(false)
  const { run, pending: saving } = useAction()
  const saveFeedback = useSaveFeedback(draftAvatar)
  const dirty = draftAvatar !== savedAvatar
  const busy = loading || preparing || saving

  const savePhoto = async () => {
    if (!dirty || busy) return
    saveFeedback.resetSaveFeedback()
    await run(
      async () => {
        const user = unwrapActionResult(await updateCurrentProfileAction({ avatarDataUrl: draftAvatar }))
        setSavedAvatar(user.avatarDataUrl)
        setDraftAvatar(user.avatarDataUrl)
        saveFeedback.confirmSaved(user.avatarDataUrl)
        onSaved()
      },
      { failed: t('profile.saveFailed') }
    )
  }

  return (
    <FieldChangesProvider
      value={{ avatarDataUrl: draftAvatar }}
      baseline={loading ? undefined : { avatarDataUrl: savedAvatar }}
    >
      <SettingsSection title={t('profile.title')}>
        <UserAvatarInput
          field='avatarDataUrl'
          name={name}
          avatar={draftAvatar}
          description={editable ? undefined : t('profile.managedByAdministrator')}
          disabled={busy || !editable}
          onChange={setDraftAvatar}
          onPendingChange={setPreparing}
        />
        {editable && (dirty || saving || saveFeedback.saved) ? (
          <SettingsBlock className='flex flex-wrap items-center justify-end gap-2'>
            <Button
              type='button'
              variant='ghost'
              disabled={!dirty || busy}
              onClick={() => setDraftAvatar(savedAvatar)}
            >
              {t('profile.discard')}
            </Button>
            <MutationButton
              type='button'
              disabled={!dirty || loading || preparing}
              pending={saving}
              animate
              pendingLabel={t('profile.saving')}
              success={saveFeedback.saved}
              onClick={() => void savePhoto()}
            >
              {t('profile.save')}
            </MutationButton>
          </SettingsBlock>
        ) : null}
      </SettingsSection>
      <UnsavedChangesGuard
        dirty={!loading && dirty}
        onDiscard={() => setDraftAvatar(savedAvatar)}
      />
    </FieldChangesProvider>
  )
}
