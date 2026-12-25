'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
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
import { deleteContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Deletes a workspace. Its home folder stays unless it is ticked here, or is not kept anyway. */
export const DeleteWorkspaceDialog = ({
  workspace,
  open,
  onOpenChange,
  onDeleted
}: {
  workspace: Pick<ContainerWorkspace, 'id' | 'name' | 'keepsHome'>
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The orchestrator took the request and deletes the workspace now. */
  onDeleted: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.delete')
  const failureText = useFailureText()
  const homeId = useId()
  const [deleteHome, setDeleteHome] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  const remove = async () => {
    if (pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await deleteContainerWorkspaceAction(workspace.id, {
        deleteHome: deleteHome || !workspace.keepsHome
      })
      if (result.ok) onDeleted(result.data)
      else setFailure(result.error)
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
        if (next) return
        setDeleteHome(false)
        setFailure(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-lg'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title', { name: workspace.name })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {t(workspace.keepsHome ? 'description' : 'descriptionWithFiles')}
            </ResponsiveDialogDescription>
          </DialogHeader>
          {workspace.keepsHome ? (
            <label
              htmlFor={homeId}
              className='flex cursor-pointer items-start gap-3'
            >
              <Checkbox
                id={homeId}
                checked={deleteHome}
                disabled={pending}
                aria-labelledby={`${homeId}-label`}
                aria-describedby={`${homeId}-note`}
                onCheckedChange={next => setDeleteHome(next === true)}
                className='mt-0.5'
              />
              <span className='grid gap-0.5'>
                <span
                  id={`${homeId}-label`}
                  className='text-sm font-medium'
                >
                  {t('home')}
                </span>
                <span
                  id={`${homeId}-note`}
                  className='text-xs text-foreground-muted'
                >
                  {deleteHome ? t('homeDeleted') : t('homeKept')}
                </span>
              </span>
            </label>
          ) : null}
          {failure ? (
            <Notice
              tone='danger'
              title={failureText.message(new ActionResultError(failure))}
              requestId={failure.requestId}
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
