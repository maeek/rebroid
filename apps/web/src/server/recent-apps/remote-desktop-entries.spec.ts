import { beforeEach, expect, it, vi } from 'vitest'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { listRecentRemoteDesktops } from './remote-desktop-entries'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const features = vi.hoisted(() => ({ on: true }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({
  readWhileOn: (_key: string, read: () => unknown, off: unknown) => (features.on ? read() : off)
}))
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))

type User = Parameters<typeof listRecentRemoteDesktops>[0]
const account = (view = true) =>
  ({
    ownerUserId: 'anna',
    isPlatformAdmin: false,
    permissions: { 'remote-desktops:view': view }
  }) as unknown as User
const visits = [
  { id: 'remote:desktop-1', openedAt: 200 },
  { id: 'remote:deleted', openedAt: 150 },
  { id: 'phone', openedAt: 100 }
]
const list = vi.mocked(remoteDesktopsClient.list)

beforeEach(() => {
  features.on = true
  list.mockReset().mockResolvedValue({
    remoteDesktops: [
      { id: 'desktop-1', name: 'Office PC', protocol: 'rdp', host: 'office.example.com', port: 3389 } as RemoteDesktop
    ],
    available: false
  })
})

it('lists the visited ones that are still there, without a status that would count as running', async () => {
  const entries = await listRecentRemoteDesktops(account(), visits)
  expect(entries).toEqual([
    {
      id: 'remote:desktop-1',
      name: 'Office PC',
      openedAt: 200,
      href: '/machines/remote/desktop-1',
      displaySize: expect.anything(),
      remote: { protocol: 'rdp', address: 'office.example.com:3389' },
      machine: {
        kind: 'remote',
        target: expect.objectContaining({ id: 'desktop-1' }),
        abilities: { view: true, create: false, open: false },
        available: false
      }
    }
  ])
  expect(list).toHaveBeenCalledWith({ userId: 'anna', scope: 'owner' })
})

it('asks nothing without a visit or the permission', async () => {
  expect(await listRecentRemoteDesktops(account(), [visits[2]])).toEqual([])
  expect(await listRecentRemoteDesktops(account(false), visits)).toEqual([])
  expect(list).not.toHaveBeenCalled()
})

it('leaves them out while the feature is off and when the read fails', async () => {
  list.mockRejectedValue(new Error('unreachable'))
  expect(await listRecentRemoteDesktops(account(), visits)).toEqual([])
  features.on = false
  expect(await listRecentRemoteDesktops(account(), visits)).toEqual([])
})
