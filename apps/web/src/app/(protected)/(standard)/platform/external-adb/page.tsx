import { ExternalAdbPageEntry } from '@/features/settings/casting/pages/external-adb/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function ExternalAdbPage() {
  await requireFeature('feature.external-devices')
  return <ExternalAdbPageEntry />
}
