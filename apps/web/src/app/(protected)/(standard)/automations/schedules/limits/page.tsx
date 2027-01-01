import { RunLimitsPageEntry } from '@/features/automations/pages/run-limits/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/schedules/limits')

const ScheduleLimitsRoute = () => <RunLimitsPageEntry trigger='schedule' />
export default ScheduleLimitsRoute
