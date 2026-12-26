'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { resetContainerWorkspaceHomeAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Deletes the saved files of a stopped container, which stays and starts with an empty home folder. */
export const ResetHomeDialog = ({
  workspace,
  open,
  onOpenChange,
  onReset
}: {
  workspace: Pick<ContainerWorkspace, 'id' | 'name'>
  open: boolean
  onOpenChange: (open: boolean) => void
  onReset: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.reset')
  const failureText = useFailureText()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  const reset = async () => {
    setPending(true)
    setFailure(null)
    try {
      const result = await resetContainerWorkspaceHomeAction(workspace.id)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      onReset(result.data)
      onOpenChange(false)
      toast({ title: t('done', { name: workspace.name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  return (
    <ConfirmMutationDialog
      open={open}
      title={t('title', { name: workspace.name })}
      description={t('description')}
      confirmLabel={t('confirm')}
      pending={pending}
      pendingLabel={t('pending')}
      error={failure ? failureText.message(new ActionResultError(failure)) : undefined}
      onConfirm={() => void reset()}
      onClosed={() => setFailure(null)}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
    />
  )
}
