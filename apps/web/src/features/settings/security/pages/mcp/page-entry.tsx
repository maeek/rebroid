import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { mayConnectAssistants } from '@/shared/permissions/workflows'
import { McpPageClient } from './page-client'

export default async function McpPageEntry() {
  const user = await getCurrentUser()
  if (!mayConnectAssistants(user.effectivePermissions)) notFound()
  // An administrator can open the page while the server is off, and read there where to turn it on.
  await requireFeature(user.isPlatformAdmin ? 'feature.workflows' : 'feature.mcp')
  return (
    <McpPageClient
      on={isFeatureEffective(await loadFeatureFlags(), 'feature.mcp')}
      tokenScopes={personalTokenScopeOptions(user.isPlatformAdmin)}
      tokenMaxExpiryDays={readAccountPolicy().apiTokenMaxExpiryDays}
    />
  )
}
