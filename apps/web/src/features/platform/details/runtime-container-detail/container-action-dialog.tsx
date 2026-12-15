'use client'

import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import {
  useContainerDetailContext,
  useContainerDetailControllerContext
} from '@/features/platform/details/runtime-container-detail/container-detail-context'
import { getActionButtonLabel } from '@/features/platform/details/runtime-container-detail/container-detail-utils'

export const ContainerActionDialog = () => {
  const { container } = useContainerDetailContext()
  const { closeActionDialog, forceRemove, isActing, pendingAction, runAction, setForceRemove } =
    useContainerDetailControllerContext()
  const t = useTranslations('platformDetails.container.actions')
  const action = pendingAction ?? 'remove'

  return (
    <ConfirmMutationDialog
      open={Boolean(pendingAction)}
      title={t(`${action}.title`, { name: container.names[0] ?? container.shortId })}
      description={t(`${action}.description`)}
      tone={action === 'remove' ? 'danger' : 'warning'}
      confirmLabel={t(getActionButtonLabel(action, forceRemove))}
      pending={isActing}
      pendingLabel={t(`${action}.pending`)}
      onConfirm={() => void runAction()}
      onOpenChange={open => {
        closeActionDialog(open)
        if (!open) {
          setForceRemove(container.state === 'removing')
        }
      }}
    >
      {pendingAction === 'remove' ? (
        <FormField
          layout='horizontal'
          label={t('forceRemove.label')}
          description={t('forceRemove.description')}
        >
          <Checkbox
            checked={forceRemove}
            onCheckedChange={checked => setForceRemove(checked === true)}
            disabled={isActing}
          />
        </FormField>
      ) : null}
    </ConfirmMutationDialog>
  )
}
