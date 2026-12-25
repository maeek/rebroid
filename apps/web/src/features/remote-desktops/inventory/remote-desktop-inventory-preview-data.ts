import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { previewRemoteDesktop } from '../preview-data'
import type { RemoteDesktopInventory } from './remote-desktop-inventory'

export const previewRemoteDesktopInventory = ({ admin = true } = {}): Extract<
  RemoteDesktopInventory,
  { status: 'ready' }
> => ({
  status: 'ready',
  abilities: remoteDesktopAbilities({ 'remote-desktops:view': true }, admin),
  list: {
    available: true,
    remoteDesktops: [
      previewRemoteDesktop,
      {
        ...previewRemoteDesktop,
        id: '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e02',
        name: 'Build server',
        protocol: 'ssh',
        host: '192.168.1.20',
        port: 22,
        ownerUserId: 'another-owner',
        identity: { pinned: null, offered: null },
        lastOpenedAt: null
      }
    ]
  },
  ownerNames: { 'another-owner': 'Alex Kim' }
})
