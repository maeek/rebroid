import { RunLimitsPageEntry } from '@/features/automations/pages/run-limits/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/webhooks/limits')

const WebhookLimitsRoute = () => <RunLimitsPageEntry trigger='webhook' />
export default WebhookLimitsRoute
