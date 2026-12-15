import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useActivityController } from '../activity-context'

export const ActivityPurgeDialog = () => {
  const t = useTranslations('settingsActivity.purge')
  const controller = useActivityController()
  return (
    <ConfirmMutationDialog
      open={controller.purgeOpen}
      onOpenChange={controller.setPurgeOpen}
      title={t('title')}
      description={t('description')}
      confirmationText='PURGE'
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={controller.isPurging}
      onConfirm={() => void controller.purgeAll()}
    />
  )
}
