import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceRegistries,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'

const browserDigest = 'sha256:3f1c9a52b8d04e6f9a7c1b2d3e4f5061728394a5b6c7d8e9f0a1b2c3d4e5f607'

export const previewWorkspace: ContainerWorkspace = {
  id: '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01',
  name: 'Research browser',
  ownerUserId: 'preview-owner',
  state: 'running',
  server: { id: 'local', name: null, state: 'ready' },
  template: { id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01', name: 'Chromium' },
  keepsHome: true,
  cleanRun: false,
  idleLimit: { minutes: 60, inheritedMinutes: 60, own: false },
  image: { id: 'browser', name: 'Chromium', digest: browserDigest, selkiesVersion: '1.6.2', updateAvailable: false },
  files: { uploads: true, downloads: true },
  memoryMb: 2048,
  cpus: 1,
  pull: null,
  problem: null,
  lastViewedAt: '2026-12-24T09:30:00.000Z',
  usedByWorkflow: false,
  stopsAt: null,
  createdAt: '2026-12-24T09:00:00.000Z',
  updatedAt: '2026-12-24T09:30:00.000Z'
}

export const previewCatalog: ContainerWorkspaceCatalog = {
  images: [
    {
      id: 'browser',
      name: 'Chromium',
      category: 'browsers',
      downloadMb: 725,
      digest: browserDigest,
      pinnedOn: '2026-12-22',
      description: '',
      registry: null,
      takesArguments: true,
      defaults: { memoryMb: 2048, cpus: 1 }
    },
    {
      id: 'desktop',
      name: 'Debian Xfce',
      category: 'desktops',
      downloadMb: 914,
      digest: 'sha256:9b2d',
      pinnedOn: '2026-12-22',
      description: '',
      registry: null,
      takesArguments: false,
      defaults: { memoryMb: 4096, cpus: 2 }
    }
  ],
  limits: { maxOpen: 3, maxCpus: 4, maxMemoryMb: 8192 },
  idleMinutes: 60,
  firewallMissing: false,
  relayInstalled: true
}

/** As an account that is no administrator reads it. */
export const previewTemplate: WorkspaceTemplate = {
  id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01',
  name: 'Chromium',
  description: '',
  enabled: true,
  image: { id: 'browser', name: 'Chromium', category: 'browsers', downloadMb: 725 },
  home: 'kept',
  containersPerUser: 1,
  idleMinutes: 60,
  needsFirewall: false,
  management: null,
  createdAt: '2026-12-24T08:00:00.000Z',
  updatedAt: '2026-12-24T08:00:00.000Z'
}

export const previewRegistries: WorkspaceRegistries = {
  builtInImages: 36,
  registries: [
    {
      id: '5f0c9a52b8d0',
      name: 'Example desktops',
      url: 'https://images.example.com/rebroid/registry.json',
      images: 12,
      templates: 2,
      refreshedAt: '2026-12-24T08:00:00.000Z'
    }
  ]
}
