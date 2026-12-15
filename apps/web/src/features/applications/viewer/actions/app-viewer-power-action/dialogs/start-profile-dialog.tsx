'use client'

import { IconPlayerPlayFilled } from '@tabler/icons-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'

export const StartProfileDialog = () => {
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
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!isRunningAction) onOpenChange(next)
      }}
    >
      <DialogContent
        data-editor-dialog=''
        className='sm:max-w-md'
        showCloseButton={!isRunningAction}
      >
        <DialogHeader>
          <DialogTitle>Start app</DialogTitle>
        </DialogHeader>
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
        <DialogActions
          onCancel={() => onOpenChange(false)}
          disabled={!app}
          pending={isRunningAction}
          pendingLabel='Starting…'
          onSubmit={onStart}
          submitLabel={
            <>
              <IconPlayerPlayFilled className='size-4' />
              Start app
            </>
          }
        />
      </DialogContent>
    </Dialog>
  )
}
