import { FeaturesPageRoute } from '@/features/platform/features/features-page'
import { requireAdmin } from '@/server/auth/authorization'
import { readUnlessAway } from '@/server/orchestrator/orchestrator-page-boundary'
import { streamed } from '@/server/streamed'
import { loadPlatformFeatures } from './page-data.server'

export default async function PlatformFeaturesPageEntry() {
  await requireAdmin()
  return <FeaturesPageRoute source={await streamed(readUnlessAway(loadPlatformFeatures))} />
}
