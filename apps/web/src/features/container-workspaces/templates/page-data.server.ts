import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { readContainerWorkspaceCatalog, readWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/reads'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { TemplateOptions } from './editor-form'

const readGroups = async () =>
  (await userService.listGroups()).map(({ id, name, description }) => ({ id, name, description }))

export const getTemplatesPageData = async () => {
  await requireAdmin()
  const [templates, groups] = await Promise.all([readWorkspaceTemplates(), readGroups()])
  return { templates, groups }
}

/** What the editor offers. Gateways that cannot be read leave the rest of it usable. */
export const getTemplateOptions = async (): Promise<TemplateOptions> => {
  await requireAdmin()
  const [catalog, groups, gateways, flags] = await Promise.all([
    readContainerWorkspaceCatalog(),
    readGroups(),
    listEgressGatewayOptionsAction(),
    loadFeatureFlags()
  ])
  return {
    catalog,
    groups,
    gateways: gateways.ok ? gateways.data : null,
    egressRouting: isFeatureEffective(flags, 'feature.egress-gateways')
  }
}
