import ConsoleDefaultsPageEntry from '@/features/platform/pages/console-defaults/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/android/viewer')

export default async function ViewerDefaultsPage() {
  await requireFeature('feature.android')
  return <ConsoleDefaultsPageEntry />
}
