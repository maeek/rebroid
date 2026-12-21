import ConsoleDefaultsPageEntry from '@/features/platform/pages/console-defaults/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function ViewerDefaultsPage() {
  await requireFeature('feature.android')
  return <ConsoleDefaultsPageEntry />
}
