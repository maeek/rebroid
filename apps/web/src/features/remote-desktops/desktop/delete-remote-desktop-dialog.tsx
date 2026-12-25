'use client'

import { useState } from 'react'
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
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)

  const remove = async () => {
    if (pending) return
    setPending(true)
    setFailure(null)
    try {
      unwrapActionResult(await deleteRemoteDesktopAction(desktop.id))
      onDeleted()
    } catch (error) {
      setFailure(error)
    } finally {
      setPending(false)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) setFailure(null)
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
              description={failureText.message(failure)}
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
