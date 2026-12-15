import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'
import { useAppsListContext } from './apps-list-context'
import type { BulkAction } from './apps-list-context'

type DialogTone = 'danger' | 'warning'

const dialogTones: Record<BulkAction, DialogTone> = { stop: 'warning', delete: 'danger' }

export const AppsListBulkDialog = () => {
  const {
    activeBulkApps,
    bulkAction,
    bulkProgress,
    closeBulkAction,
    closePendingAppAction,
    confirmBulkAction,
    confirmPendingAppAction,
    isBulkWorking,
    pendingAppAction,
    removeDataOnDelete
  } = useAppsListContext()
  const t = useTranslations('applications.list.dialog')
  const deleteDescription = (removeData: boolean, bulk = false) => {
    if (bulk) return removeData ? t('deleteBulkWithData') : t('deleteBulkKeepData')
    return removeData ? t('deleteWithData') : t('deleteKeepData')
  }

  const selectedAction = bulkAction ?? 'delete'
  const pendingAction = pendingAppAction?.action ?? 'delete'
  const confirmedApps = bulkProgress?.apps ?? activeBulkApps
  const appCount = confirmedApps.length
  let stopTargets = confirmedApps
  if (bulkAction !== 'stop') stopTargets = pendingAppAction?.action === 'stop' ? [pendingAppAction.app] : []
  const stop = useStopConfirmation(stopTargets)
  const selectedDetails =
    appCount > 0 ? { label: t('selectedApps'), content: confirmedApps.map(app => app.name).join(', ') } : undefined

  return (
    <>
      <ConfirmMutationDialog
        open={bulkAction !== null}
        title={
          selectedAction === 'stop'
            ? t('stopBulkTitle', { count: appCount })
            : t('deleteBulkTitle', { count: appCount })
        }
        description={
          selectedAction === 'stop'
            ? stop.description
            : deleteDescription(bulkProgress?.removeDataOnDelete ?? removeDataOnDelete, true)
        }
        details={selectedAction === 'stop' ? (stop.details ?? selectedDetails) : selectedDetails}
        tone={dialogTones[selectedAction]}
        confirmLabel={selectedAction === 'stop' ? t('stopBulk') : t('deleteBulk')}
        confirmDisabled={appCount === 0 || (selectedAction === 'stop' && stop.checking)}
        pendingLabel={bulkAction === 'stop' ? t('sendingStop') : t('sendingDelete')}
        pending={isBulkWorking}
        onOpenChange={open => {
          if (!open) {
            closeBulkAction()
          }
        }}
        onConfirm={() => void confirmBulkAction()}
      >
        {bulkProgress ? (
          <p
            role='status'
            aria-atomic='true'
            className='text-sm tabular-nums text-foreground-muted'
          >
            {t('progress', {
              accepted: bulkProgress.accepted,
              pending: appCount - bulkProgress.accepted - bulkProgress.failed,
              failed: bulkProgress.failed
            })}
          </p>
        ) : null}
      </ConfirmMutationDialog>
      <ConfirmMutationDialog
        open={pendingAppAction !== null}
        title={
          pendingAction === 'stop'
            ? t('stopTitle', { name: pendingAppAction?.app.name ?? t('selectedApp') })
            : t('deleteTitle', { name: pendingAppAction?.app.name ?? t('selectedApp') })
        }
        description={pendingAction === 'stop' ? stop.description : deleteDescription(removeDataOnDelete)}
        confirmDisabled={pendingAction === 'stop' && stop.checking}
        tone={dialogTones[pendingAction]}
        confirmLabel={pendingAction === 'stop' ? t('stop') : t('delete')}
        pendingLabel={pendingAppAction?.action === 'stop' ? t('stopping') : t('deleting')}
        pending={isBulkWorking}
        onOpenChange={open => {
          if (!open) {
            closePendingAppAction()
          }
        }}
        onConfirm={() => void confirmPendingAppAction()}
      />
    </>
  )
}
