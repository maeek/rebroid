import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { previewWorkspace } from '../preview-data'
import type { ContainerWorkspaceInventory } from './container-workspace-inventory'

export const previewContainerWorkspaceInventory = ({ admin = true } = {}): Extract<
  ContainerWorkspaceInventory,
  { status: 'ready' }
> => ({
  status: 'ready',
  abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, admin),
  list: {
    workspaces: [
      previewWorkspace,
      {
        ...previewWorkspace,
        id: '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c02',
        name: 'Office desktop',
        ownerUserId: 'another-owner',
        state: 'stopped',
        template: { id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d02', name: 'Accounting' },
        keepsHome: false,
        image: { ...previewWorkspace.image, id: 'desktop', name: 'Debian Xfce' }
      }
    ]
  },
  ownerNames: { 'another-owner': 'Alex Kim' }
})
