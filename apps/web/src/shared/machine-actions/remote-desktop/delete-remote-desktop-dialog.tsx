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
import { useAction } from '@/hooks/use-action'
import { deleteRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** Deletes the entry. The computer itself is not touched. */
export const DeleteRemoteDesktopDialog = ({
  desktop,
  open,
  onOpenChange,
  onDeleted
}: {
  desktop: Pick<RemoteDesktop, 'id' | 'name'>
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}) => {
  const t = useTranslations('remoteDesktops.delete')
  const { run, pending, failure, clearFailure } = useAction()

  const remove = () =>
    run(async () => {
      unwrapActionResult(await deleteRemoteDesktopAction(desktop.id))
      onDeleted()
    })

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) clearFailure()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-lg'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title', { name: desktop.name })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          {failure ? (
            <Notice
              tone='danger'
              title={t('failed')}
              description={failure.message}
            />
          ) : null}
          <DialogActions
            submitLabel={t('confirm')}
            submitVariant='danger'
            pending={pending}
            pendingLabel={t('pending')}
            onSubmit={() => void remove()}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
