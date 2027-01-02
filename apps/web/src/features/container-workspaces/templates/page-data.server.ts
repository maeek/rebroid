import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import {
  readContainerWorkspaceCatalog,
  readWorkspaceServers,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { TemplateOptionReads } from './editor-form'

const readGroups = async () =>
  (await userService.listGroups()).map(({ id, name, description }) => ({ id, name, description }))

export const getTemplatesPageData = async () => {
  await requireAdmin()
  const [source, groups] = await Promise.all([streamed(readOrchestratorPage(readWorkspaceTemplates)), readGroups()])
  return { source, groups }
}

const readOptions = async () => {
  const [catalog, groups, flags] = await Promise.all([
    readContainerWorkspaceCatalog(),
    readGroups(),
    loadFeatureFlags()
  ])
  return { catalog, groups, egressRouting: isFeatureEffective(flags, 'feature.egress-gateways') }
}

const readServers = async () => {
  try {
    return await readWorkspaceServers()
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

/** What the editor offers. Gateways and servers that cannot be read leave the rest of it usable. */
export const getTemplateOptions = async (): Promise<TemplateOptionReads> => {
  await requireAdmin()
  const [options, gateways, servers] = await Promise.all([
    streamed(readOrchestratorPage(readOptions)),
    streamed(listEgressGatewayOptionsAction().then(result => (result.ok ? result.data : null))),
    streamed(readServers())
  ])
  return { options, gateways, servers }
}
