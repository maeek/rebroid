'use client'

import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { getActionButtonLabel, type ContainerPendingAction } from './container-detail-utils'

/** Confirms an action on one container, on its page and in the list. */
export const ContainerActionDialog = ({
  action,
  name,
  pending,
  forceRemove,
  onForceRemoveChange,
  onConfirm,
  onClose
}: {
  action: ContainerPendingAction | null
  name: string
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
      description={t(`${shown}.description`)}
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
