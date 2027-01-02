import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { readEveryAssistant, readOwnAssistant, readOwnAssistants } from '@/server/users/assistants'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { mayConnectAssistants } from '@/shared/permissions/workflows'
import { ConnectAssistantPage } from './connect/connect-page'
import { AssistantPage } from './detail/assistant-page'
import { McpPage } from './mcp-frame'

/** Who may open the pages. An administrator can while the server is off, to turn it on there. */
const requireMcpUser = async () => {
  const user = await getCurrentUser()
  if (!mayConnectAssistants(user.effectivePermissions)) notFound()
  await requireFeature(user.isPlatformAdmin ? 'feature.workflows' : 'feature.mcp')
  return user
}

/** What decides about an assistant of the account, for the browser. */
const readBounds = ({ isPlatformAdmin, effectivePermissions }: Awaited<ReturnType<typeof requireMcpUser>>) => {
  const { assistantRules, shell } = readAccessRules()
  return {
    limit: { assistantRules, shell },
    account: { isPlatformAdmin, permissions: effectivePermissions },
    maxExpiryDays: readAccountPolicy().apiTokenMaxExpiryDays
  }
}

/** The frame of the lists and the limit: one read for all of them. */
export const McpPageEntry = async ({ children }: { children?: ReactNode }) => {
  const user = await requireMcpUser()
  const [features, assistants, everyone] = await Promise.all([
    loadFeatureFlags(),
    readOwnAssistants(),
    user.isPlatformAdmin ? readEveryAssistant() : null
  ])
  return (
    <McpPage
      on={isFeatureEffective(features, 'feature.mcp')}
      assistants={assistants}
      administration={everyone && { everyone, rules: readAccessRules() }}
    >
      {children}
    </McpPage>
  )
}

/** The pages of administrators in the frame, which shows them. */
export const McpAdministrationEntry = async () => {
  if (!(await getCurrentUser()).isPlatformAdmin) notFound()
  return null
}

export const ConnectAssistantEntry = async () => {
  const user = await requireMcpUser()
  await requireFeature('feature.mcp')
  return <ConnectAssistantPage {...readBounds(user)} />
}

export const AssistantEntry = async ({ params }: { params: Promise<{ assistantId: string }> }) => {
  const user = await requireMcpUser()
  const assistant = await readOwnAssistant((await params).assistantId)
  if (!assistant) notFound()
  return (
    <AssistantPage
      // What a page edits belongs to one assistant.
      key={assistant.id}
      assistant={assistant}
      {...readBounds(user)}
    />
  )
}
