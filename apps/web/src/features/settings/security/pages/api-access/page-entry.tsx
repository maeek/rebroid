import { requireAdmin } from '@/server/auth/authorization'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { ApiAccessPageClient } from './page-client'

export default async function ApiAccessPageEntry() {
  await requireAdmin()
  const manifest = await loadFeatureFlags()
  return (
    <ApiAccessPageClient
      initialRules={readAccessRules()}
      assistantsOn={isFeatureEffective(manifest, 'feature.mcp')}
    />
  )
}
