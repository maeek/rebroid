'use client'

import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { getActionButtonLabel, type ContainerPendingAction } from './container-detail-utils'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'

/** Confirms an action on one container, on its page and in the list. */
export const ContainerActionDialog = ({
  action,
  name,
  machine,
  pending,
  forceRemove,
  onForceRemoveChange,
  onConfirm,
  onClose
}: {
  action: ContainerPendingAction | null
  name: string
  /** The container as workflows name it, so that the dialog says when a run uses it. */
  machine: WorkflowMachineRef | null
  pending: boolean
  forceRemove: boolean
  onForceRemoveChange: (force: boolean) => void
  onConfirm: () => void
  onClose: () => void
}) => {
  const t = useTranslations('platformDetails.container.actions')
  // The text stays while the dialog closes.
  const shown = action ?? 'remove'

  return (
    <ConfirmMutationDialog
      open={action !== null}
      title={t(`${shown}.title`, { name })}
      description={<RunAwareDescription machines={[machine]}>{t(`${shown}.description`)}</RunAwareDescription>}
      tone={shown === 'remove' || shown === 'kill' ? 'danger' : 'warning'}
      confirmLabel={t(getActionButtonLabel(shown, forceRemove))}
      pending={pending}
      pendingLabel={t(`${shown}.pending`)}
      onConfirm={onConfirm}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      {action === 'remove' ? (
        <FormField
          layout='horizontal'
          label={t('forceRemove.label')}
          description={t('forceRemove.description')}
        >
          <Checkbox
            checked={forceRemove}
            onCheckedChange={checked => onForceRemoveChange(checked === true)}
            disabled={pending}
          />
        </FormField>
      ) : null}
    </ConfirmMutationDialog>
  )
}
