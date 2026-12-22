import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { machineSectionPage } from '@/features/virtual-machines/machine/machine-page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/machines/vm/[hostId]/[uuid]/activity')

export default machineSectionPage('activity', activity => <ActivityEventsTable {...activity} />)
