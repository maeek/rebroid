import { CastingPageEntry } from '@/features/settings/casting/pages/casting/page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function CastingPage() {
  await requireFeature('feature.android')
  return <CastingPageEntry />
}
