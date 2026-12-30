'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { containerWorkspaceKeepsFiles } from '@/shared/model/machines/container-workspace'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Asks before the stop of a container that loses its files with it, or that a run uses. */
export const StopWorkspaceDialog = ({
  workspace,
  open,
  pending,
  onOpenChange,
  onConfirm
}: {
  workspace: Pick<ContainerWorkspace, 'id' | 'name' | 'keepsHome' | 'cleanRun'>
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) => {
  const t = useTranslations('containerWorkspaces')
  const keepsFiles = containerWorkspaceKeepsFiles(workspace)
  return (
    <ConfirmMutationDialog
      open={open}
      title={t('stop.title', { name: workspace.name })}
      description={
        <RunAwareDescription machines={[{ kind: 'container-workspace', id: workspace.id }]}>
          {t(keepsFiles ? 'stop.keepsFiles' : 'stop.description')}
        </RunAwareDescription>
      }
      confirmLabel={t(keepsFiles ? 'actions.stop' : 'stop.confirm')}
      tone={keepsFiles ? 'warning' : undefined}
      pending={pending}
      pendingLabel={t('actions.stopping')}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  )
}
