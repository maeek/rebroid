'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Asks before the stop of a container that loses its files with it. */
export const StopWorkspaceDialog = ({
  workspace,
  pending,
  onClose,
  onConfirm
}: {
  /** The container to stop, or null while the dialog is closed. */
  workspace: ContainerWorkspace | null
  pending: boolean
  onClose: () => void
  onConfirm: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces')
  return (
    <ConfirmMutationDialog
      open={workspace !== null}
      title={t('stop.title', { name: workspace?.name ?? '' })}
      description={t('stop.description')}
      confirmLabel={t('stop.confirm')}
      pending={pending}
      pendingLabel={t('actions.stopping')}
      onConfirm={() => {
        if (workspace) onConfirm(workspace)
      }}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    />
  )
}
