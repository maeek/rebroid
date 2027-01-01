import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { readAssistantTokens, readOwnAssistantTokens } from '@/server/users/assistant-tokens'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { mayConnectAssistants } from '@/shared/permissions/workflows'
import { McpPage } from './mcp-page'

/** The frame of the MCP page: one read for both sections. */
export const McpPageEntry = async ({ children }: { children?: ReactNode }) => {
  const user = await getCurrentUser()
  if (!mayConnectAssistants(user.effectivePermissions)) notFound()
  // An administrator can open the page while the server is off, to turn it on there.
  await requireFeature(user.isPlatformAdmin ? 'feature.workflows' : 'feature.mcp')
  const [features, ownTokens, tokens] = await Promise.all([
    loadFeatureFlags(),
    readOwnAssistantTokens(),
    user.isPlatformAdmin ? readAssistantTokens() : null
  ])
  const rules = readAccessRules()
  const { assistantRules, shell } = rules
  return (
    <McpPage
      on={isFeatureEffective(features, 'feature.mcp')}
      tokenOffer={{
        scopes: personalTokenScopeOptions(user.isPlatformAdmin),
        maxExpiryDays: readAccountPolicy().apiTokenMaxExpiryDays
      }}
      access={{
        // The lists of commands are for who decides about them.
        rules: user.isPlatformAdmin ? rules : { assistantRules, shell },
        own: readOwnAssistantLimits(user.id),
        ownTokens,
        tokens
      }}
    >
      {children}
    </McpPage>
  )
}
