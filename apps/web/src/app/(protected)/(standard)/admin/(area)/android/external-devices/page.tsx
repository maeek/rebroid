import { ExternalAdbPageEntry } from '@/features/settings/casting/pages/external-adb/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/android/external-devices')

export default async function ExternalAdbPage() {
  await requireFeature('feature.external-devices')
  return <ExternalAdbPageEntry />
}
