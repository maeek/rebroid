'use client'

import { IconPlayerPlayFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'

export const StartProfileDialog = () => {
  const t = useTranslations('viewer.actions.power')
  const {
    app,
    canDeleteProfiles,
    isRunningAction,
    open,
    profileMode,
    profileName,
    savedProfiles,
    onModeChange,
    onNameChange,
    onOpenChange,
    onProfileDelete,
    onStart
  } = useRuntimePowerActionContext()

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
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
        pending={isRunningAction}
        onSubmit={onStart}
      >
        <ApplicationProfileSelect
          mode={profileMode}
          name={profileName}
          savedProfiles={savedProfiles}
          selectedProfile={app ? { mode: app.profileMode, name: app.profileName ?? 'default' } : undefined}
          disabled={isRunningAction}
          canDeleteProfiles={canDeleteProfiles}
          onDeleteProfile={onProfileDelete}
          onModeChange={onModeChange}
          onNameChange={onNameChange}
        />
      </DialogForm>
    </FormDialog>
  )
}
