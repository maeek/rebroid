'use client'

import { IconPlayerPlayFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { useRuntimePowerActionContext } from './runtime-power-action-context'

export const StartProfileDialog = () => {
  const t = useTranslations('viewer.actions.power')
  const { app, canDeleteProfiles, dialog, profile, runningAction, closeDialog, confirm, deleteProfile } =
    useRuntimePowerActionContext()
  const starting = runningAction === 'start'

  return (
    <FormDialog
      open={dialog === 'start'}
      onOpenChange={closeDialog}
      size='md'
      editor
      title={t('startApp')}
    >
      <DialogForm
        submitLabel={
          <>
            <IconPlayerPlayFilled className='size-4' />
            {t('startApp')}
          </>
        }
        pendingLabel={t('phase.starting')}
        submitDisabled={!app}
        pending={starting}
        onSubmit={() => confirm('start')}
      >
        <ApplicationProfileSelect
          mode={profile.profileMode}
          name={profile.profileName}
          savedProfiles={profile.savedProfiles}
          selectedProfile={app ? { mode: app.profileMode, name: app.profileName ?? 'default' } : undefined}
          disabled={starting}
          canDeleteProfiles={canDeleteProfiles}
          onDeleteProfile={deleteProfile}
          onModeChange={profile.handleProfileModeChange}
          onNameChange={profile.setProfileName}
        />
      </DialogForm>
    </FormDialog>
  )
}
