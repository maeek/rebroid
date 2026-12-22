import { externalDeviceSectionPage } from '@/features/applications/pages/external-devices/device-detail'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/machines/external/[id]/activity')

export default externalDeviceSectionPage('activity', activity => <ActivityEventsTable {...activity} />)
