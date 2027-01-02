'use client'

import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { Notice } from '@/components/ui/notice'
import { updateRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { changesEndpoint } from '@/shared/ui/remote-desktop-form/remote-desktop-draft'
import { RemoteDesktopFields } from '@/shared/ui/remote-desktop-form/remote-desktop-fields'
import { useRemoteDesktopForm } from '@/shared/ui/remote-desktop-form/use-remote-desktop-form'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const EditForm = ({ desktop, onSaved }: { desktop: RemoteDesktop; onSaved: (desktop: RemoteDesktop) => void }) => {
  const t = useTranslations('remoteDesktops.edit')
  const form = useRemoteDesktopForm({
    desktop,
    save: async input => unwrapActionResult(await updateRemoteDesktopAction({ id: desktop.id, desktop: input })),
    onSaved
  })
  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={form.pending}
      failure={form.failure}
      failureTitle={t('failed')}
      onSubmit={() => void form.submit()}
    >
      <RemoteDesktopFields
        draft={form.draft}
        hosts={form.hosts}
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
    </DialogForm>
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
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      size='2xl'
      title={t('title', { name: desktop.name })}
      description={t('description')}
    >
      <EditForm
        desktop={desktop}
        onSaved={onSaved}
      />
    </FormDialog>
  )
}
