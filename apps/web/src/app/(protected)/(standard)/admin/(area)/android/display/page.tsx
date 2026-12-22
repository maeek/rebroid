import { CastingPageEntry } from '@/features/settings/casting/pages/casting/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/android/display')

export default async function CastingPage() {
  await requireFeature('feature.android')
  return <CastingPageEntry />
}
