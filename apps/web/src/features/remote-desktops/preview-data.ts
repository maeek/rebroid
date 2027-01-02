import { plainConnectionAccess } from '@/shared/testing/connection-access'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

export const previewRemoteDesktop: RemoteDesktop = {
  id: '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01',
  name: 'Office PC',
  protocol: 'rdp',
  host: 'office.example.com',
  port: 3389,
  connectsFrom: { hostId: 'local', name: 'This server', state: 'ready' },
  ...plainConnectionAccess,
  ownerUserId: 'preview-owner',
  identity: { pinned: '3f1c9a52b8d04e6f9a7c1b2d3e4f5061728394a5b6c7d8e9f0a1b2c3d4e5f607', offered: null },
  lastOpenedAt: '2026-12-24T09:30:00.000Z',
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T09:00:00.000Z'
}
