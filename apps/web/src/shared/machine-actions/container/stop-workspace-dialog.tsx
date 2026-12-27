'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Asks before the stop of a container that loses its files with it. */
export const StopWorkspaceDialog = ({
  workspace: { name },
  open,
  pending,
  onOpenChange,
  onConfirm
}: {
  workspace: Pick<ContainerWorkspace, 'name'>
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) => {
  const t = useTranslations('containerWorkspaces')
  return (
    <ConfirmMutationDialog
      open={open}
      title={t('stop.title', { name })}
      description={t('stop.description')}
      confirmLabel={t('stop.confirm')}
      pending={pending}
      pendingLabel={t('actions.stopping')}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  )
}
