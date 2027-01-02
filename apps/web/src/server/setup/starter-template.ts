import type {
  ContainerWorkspaceCatalog,
  ContainerWorkspaceCatalogImage,
  SaveWorkspaceTemplateInput
} from '@/shared/contracts/container-workspaces'

/** The workspace that the editor would save for an image without a change: for everyone, with internet, a kept home and any server. */
export const starterTemplate = (
  { id, name, defaults }: Pick<ContainerWorkspaceCatalogImage, 'id' | 'name' | 'defaults'>,
  limits: ContainerWorkspaceCatalog['limits']
): SaveWorkspaceTemplateInput => ({
  name,
  description: '',
  color: null,
  enabled: true,
  image: { source: 'catalogue', id },
  home: 'kept',
  containersPerUser: 1,
  audience: 'everyone',
  groupIds: [],
  servers: null,
  settings: {
    memoryMb: Math.min(defaults.memoryMb, limits.maxMemoryMb),
    cpus: Math.min(defaults.cpus, limits.maxCpus),
    idleMinutes: null,
    clipboard: true,
    uploads: true,
    downloads: true,
    network: { internet: true, localNetworks: [], allLocalNetworks: false, egressGatewayId: null },
    appArguments: '',
    environment: [],
    command: []
  }
})
