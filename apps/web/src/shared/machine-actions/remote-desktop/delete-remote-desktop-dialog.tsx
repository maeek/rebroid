'use client'

import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { deleteRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

type DeleteRemoteDesktopProps = {
  desktop: Pick<RemoteDesktop, 'id' | 'name'>
  onDeleted: () => void
}

const DeleteForm = ({ desktop, onDeleted }: DeleteRemoteDesktopProps) => {
  const t = useTranslations('remoteDesktops.delete')
  const { run, pending, failure } = useAction()

  const remove = () =>
    run(async () => {
      unwrapActionResult(await deleteRemoteDesktopAction(desktop.id))
      onDeleted()
    })

  return (
    <DialogForm
      submitLabel={t('confirm')}
      submitVariant='danger'
      pendingLabel={t('pending')}
      pending={pending}
      failure={failure}
      failureTitle={t('failed')}
      onSubmit={() => void remove()}
    />
  )
}

/** Deletes the entry. The computer itself is not touched. */
export const DeleteRemoteDesktopDialog = ({
  open,
  onOpenChange,
  ...form
}: DeleteRemoteDesktopProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('remoteDesktops.delete')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { name: form.desktop.name })}
      description={t('description')}
    >
      <DeleteForm {...form} />
    </FormDialog>
  )
}
