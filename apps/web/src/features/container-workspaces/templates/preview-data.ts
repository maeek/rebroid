import { previewCatalog, previewTemplate } from '../preview-data'
import type { TemplateOptionReads, TemplateOptions } from './editor-form'
import type { WorkspaceTemplate, WorkspaceTemplateSettings } from '@/shared/contracts/container-workspaces'

export const previewGroups: TemplateOptions['groups'] = [
  { id: 'group-office', name: 'Office', description: 'Everyone who works in the office' },
  { id: 'group-school', name: 'School', description: '' }
]

export const previewOptions: TemplateOptions = {
  catalog: previewCatalog,
  groups: previewGroups,
  gateways: [{ id: 'gateway-sweden', name: 'Sweden VPN', state: 'connected' }],
  servers: [
    { id: 'local', name: null, state: 'ready', problem: null, freeMemoryMb: 12_288 },
    { id: 'lab-1', name: 'Lab 1', state: 'ready', problem: null, freeMemoryMb: 48_128 },
    { id: 'lab-2', name: 'Lab 2', state: 'away', problem: null, freeMemoryMb: null }
  ],
  egressRouting: true
}

export const previewOptionReads: TemplateOptionReads = {
  options: { value: { ok: true, data: previewOptions } },
  gateways: { value: previewOptions.gateways ?? null },
  servers: { value: previewOptions.servers ?? null }
}

const previewSettings: WorkspaceTemplateSettings = {
  memoryMb: 2048,
  cpus: 1,
  idleMinutes: null,
  clipboard: true,
  uploads: true,
  downloads: true,
  network: { internet: true, localNetworks: [], allLocalNetworks: false, egressGatewayId: null },
  appArguments: '',
  environment: [],
  command: []
}

/** As an administrator reads it. */
export const managedTemplate: WorkspaceTemplate = {
  ...previewTemplate,
  management: {
    audience: 'everyone',
    groupIds: [],
    servers: ['local'],
    imageReference: null,
    settings: previewSettings,
    containers: 2
  }
}

/** One of each kind of row. */
export const previewTemplates: WorkspaceTemplate[] = [
  managedTemplate,
  {
    ...managedTemplate,
    id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d02',
    name: 'Private browser',
    description: 'Leaves nothing behind',
    home: 'temporary',
    management: {
      ...managedTemplate.management!,
      audience: 'groups',
      groupIds: ['group-office', 'group-school'],
      containers: 0,
      settings: {
        ...previewSettings,
        idleMinutes: 30,
        clipboard: false,
        uploads: false,
        downloads: false,
        network: {
          internet: true,
          localNetworks: ['192.168.1.0/24'],
          allLocalNetworks: false,
          egressGatewayId: 'gateway-sweden'
        },
        appArguments: '--incognito',
        environment: [{ name: 'LANG', value: 'pl_PL.UTF-8' }]
      }
    }
  },
  {
    ...managedTemplate,
    id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d03',
    name: 'Accounting desktop with the long name of a department',
    enabled: false,
    home: 'kept',
    image: { id: null, name: 'Own image', category: null, downloadMb: null },
    management: {
      audience: 'groups',
      groupIds: [],
      imageReference: 'registry.example.com/accounting/desktop:2026.12',
      servers: null,
      settings: null,
      containers: 1
    }
  }
]
