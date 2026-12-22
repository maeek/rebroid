import PlatformRuntimePageEntry from '@/features/settings/orchestrator/pages/platform-runtime/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/android/defaults')

export default async function AndroidDefaultsPage() {
  await requireFeature('feature.android')
  return <PlatformRuntimePageEntry />
}
