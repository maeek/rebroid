'use client'

import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { updateRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { changesEndpoint } from '@/shared/ui/remote-desktop-form/remote-desktop-draft'
import { RemoteDesktopFields } from '@/shared/ui/remote-desktop-form/remote-desktop-fields'
import { useRemoteDesktopForm } from '@/shared/ui/remote-desktop-form/use-remote-desktop-form'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const EditForm = ({ desktop, onSaved }: { desktop: RemoteDesktop; onSaved: (desktop: RemoteDesktop) => void }) => {
  const t = useTranslations('remoteDesktops.edit')
  const failureText = useFailureText()
  const form = useRemoteDesktopForm({
    desktop,
    save: input => updateRemoteDesktopAction(desktop.id, input),
    onSaved
  })
  return (
    <form
      noValidate
      className='grid gap-5'
      onSubmit={event => void form.submit(event)}
    >
      <RemoteDesktopFields
        draft={form.draft}
        onChange={form.change}
        invalid={form.invalid}
        access={form.access}
        accessInvalid={form.accessInvalid}
        disabled={form.pending}
      />
      {changesEndpoint(desktop, form.draft) ? (
        <Notice
          tone='info'
          description={t('forgets')}
        />
      ) : null}
      {form.failure ? (
        <Notice
          tone='danger'
          title={t('failed')}
          description={failureText.message(form.failure)}
        />
      ) : null}
      <DialogActions
        submitLabel={t('submit')}
        pending={form.pending}
        pendingLabel={t('pending')}
      />
    </form>
  )
}

/** Changes a saved remote desktop. The form starts from what is saved each time it opens. */
export const EditRemoteDesktopDialog = ({
  desktop,
  open,
  onOpenChange,
  onSaved
}: {
  desktop: RemoteDesktop
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (desktop: RemoteDesktop) => void
}) => {
  const t = useTranslations('remoteDesktops.edit')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title', { name: desktop.name })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <EditForm
            desktop={desktop}
            onSaved={onSaved}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
