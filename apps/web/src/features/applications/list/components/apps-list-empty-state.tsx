import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { StateView } from '@/shared/ui/state-view'

export const AppsListEmptyState = ({ canCreate }: { canCreate: boolean }) => (
  <StateView
    scope='grid'
    headingLevel={2}
    kind='empty'
    artworkSize='page'
    title={`No ${inventoryLabels.managed.toLowerCase()} yet`}
    description={
      canCreate
        ? 'Create a separate Android environment for your work.'
        : `No ${inventoryLabels.managed.toLowerCase()} are available for your account.`
    }
  />
)
