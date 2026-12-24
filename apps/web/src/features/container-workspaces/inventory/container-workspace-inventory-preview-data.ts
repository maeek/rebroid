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
        image: { ...previewWorkspace.image, id: 'desktop', name: 'Debian with Xfce' }
      }
    ]
  },
  ownerNames: { 'another-owner': 'Alex Kim' }
})
