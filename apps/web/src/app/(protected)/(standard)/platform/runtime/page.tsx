import PlatformRuntimePageEntry from '@/features/settings/orchestrator/pages/platform-runtime/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function AndroidDefaultsPage() {
  await requireFeature('feature.android')
  return <PlatformRuntimePageEntry />
}
