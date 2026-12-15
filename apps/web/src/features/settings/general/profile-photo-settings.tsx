'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { UserAvatarInput } from '@/features/settings/general/user-avatar-input'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { updateCurrentProfileAction } from '@/server/users/actions/update-current-profile-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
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
  const failureText = useFailureText()
  const [savedAvatar, setSavedAvatar] = useState(avatar)
  const [draftAvatar, setDraftAvatar] = useState(avatar)
  const [preparing, setPreparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const saveFeedback = useSaveFeedback(draftAvatar)
  const dirty = draftAvatar !== savedAvatar
  const busy = loading || preparing || saving

  const savePhoto = async () => {
    if (!dirty || busy) return
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      const user = unwrapActionResult(await updateCurrentProfileAction({ avatarDataUrl: draftAvatar }))
      setSavedAvatar(user.avatarDataUrl)
      setDraftAvatar(user.avatarDataUrl)
      saveFeedback.confirmSaved(user.avatarDataUrl)
      onSaved()
    } catch (error) {
      toast({ title: 'Could not save profile photo', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <FieldChangesProvider
      value={{ avatarDataUrl: draftAvatar }}
      baseline={loading ? undefined : { avatarDataUrl: savedAvatar }}
    >
      <Section
        surface='plain'
        title='Profile'
      >
        <UserAvatarInput
          field='avatarDataUrl'
          name={name}
          avatar={draftAvatar}
          disabled={busy || !editable}
          onChange={setDraftAvatar}
          onPendingChange={setPreparing}
        />
        {editable ? null : <p className='text-sm text-foreground-muted'>Your administrator manages profile photos.</p>}
        <div
          hidden={!editable}
          className='flex flex-wrap gap-2'
        >
          <Button
            type='button'
            variant='ghost'
            disabled={!dirty || busy}
            onClick={() => setDraftAvatar(savedAvatar)}
          >
            Discard changes
          </Button>
          <MutationButton
            type='button'
            disabled={!dirty || loading || preparing}
            pending={saving}
            animate
            pendingLabel='Saving…'
            success={saveFeedback.saved}
            onClick={() => void savePhoto()}
          >
            Save photo
          </MutationButton>
        </div>
      </Section>
      <UnsavedChangesGuard
        dirty={!loading && dirty}
        onDiscard={() => setDraftAvatar(savedAvatar)}
      />
    </FieldChangesProvider>
  )
}
