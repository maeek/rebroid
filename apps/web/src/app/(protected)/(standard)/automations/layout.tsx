import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayConnectAssistants } from '@/shared/permissions/workflows'

/** The MCP page needs no right to manage workflows. Every other page below asks for it itself too. */
export default async function AutomationsLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUserContext()
  if (!hasPermission(user.permissions, 'automations:manage') && !mayConnectAssistants(user.permissions)) notFound()
  return children
}
