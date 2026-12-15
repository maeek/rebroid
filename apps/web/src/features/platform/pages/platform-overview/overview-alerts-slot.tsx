import { loadOverviewAlertInputs } from '@/server/platform/overview-alerts'
import { OverviewAlerts } from './ui/overview-alerts'

/** Streams in behind a Suspense boundary: Overview renders first, the alerts arrive when their sources answer. */
export const OverviewAlertsSlot = async () => {
  const inputs = await loadOverviewAlertInputs().catch(() => null)
  return <OverviewAlerts initialInputs={inputs} />
}
