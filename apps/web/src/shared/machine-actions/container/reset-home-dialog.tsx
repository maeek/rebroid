'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { resetContainerWorkspaceHomeAction } from '@/server/orchestrator/container-workspaces/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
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
  const { run, pending, failure, clearFailure } = useAction()

  const reset = () =>
    run(async () => {
      onReset(unwrapActionResult(await resetContainerWorkspaceHomeAction(workspace.id)))
      onOpenChange(false)
      toast({ title: t('done', { name: workspace.name }), variant: 'success' })
    })

  return (
    <ConfirmMutationDialog
      open={open}
      title={t('title', { name: workspace.name })}
      description={
        <RunAwareDescription machines={[{ kind: 'container-workspace', id: workspace.id }]}>
          {t('description')}
        </RunAwareDescription>
      }
      confirmLabel={t('confirm')}
      pending={pending}
      pendingLabel={t('pending')}
      error={failure?.message}
      onConfirm={() => void reset()}
      onClosed={clearFailure}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
    />
  )
}
