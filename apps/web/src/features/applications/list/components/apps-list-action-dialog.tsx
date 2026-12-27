import { DeviceActionDialog } from '@/shared/machine-actions/android/device-action-dialog'
import { useAppsListContext } from './apps-list-context'

/** Asks before one device of the list is stopped or deleted. */
export const AppsListActionDialog = () => {
  const { closePendingAppAction, confirmPendingAppAction, isBulkWorking, pendingAppAction, removeDataOnDelete } =
    useAppsListContext()
  return (
    <DeviceActionDialog
      asked={pendingAppAction}
      removesData={removeDataOnDelete}
      pending={isBulkWorking}
      onClose={closePendingAppAction}
      onConfirm={() => void confirmPendingAppAction()}
    />
  )
}
