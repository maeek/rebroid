import { beforeEach, expect, it, vi } from 'vitest'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { previewRemoteDesktop } from '../preview-data'
import { loadRemoteDesktopInventory } from './remote-desktop-inventory.server'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

type User = Parameters<typeof loadRemoteDesktopInventory>[0]
const account = (isPlatformAdmin: boolean, view = true) =>
  ({ ownerUserId: 'anna', isPlatformAdmin, permissions: { 'remote-desktops:view': view } }) as unknown as User
const flags = (effective: boolean) =>
  vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [{ key: 'feature.remote-desktops', effective }] } as never)
const list = vi.mocked(remoteDesktopsClient.list)

beforeEach(() => {
  flags(true)
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  list
    .mockReset()
    .mockResolvedValue({ remoteDesktops: [{ ...previewRemoteDesktop, ownerUserId: 'jan' }], available: true })
})

it('says nothing to an account without access or while the feature is off', async () => {
  expect(await loadRemoteDesktopInventory(account(false, false))).toEqual({ status: 'hidden' })
  flags(false)
  expect(await loadRemoteDesktopInventory(account(true))).toEqual({ status: 'hidden' })
  expect(list).not.toHaveBeenCalled()
})

it('reads every one for an administrator and the own ones for anyone else', async () => {
  expect(await loadRemoteDesktopInventory(account(true))).toMatchObject({
    status: 'ready',
    abilities: { create: true },
    ownerNames: { jan: 'Jan' }
  })
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  expect(await loadRemoteDesktopInventory(account(false))).toMatchObject({ abilities: { create: false } })
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('is unavailable, not hidden, when the features or the list could not be read', async () => {
  vi.mocked(loadFeatureFlags).mockResolvedValue(null)
  expect(await loadRemoteDesktopInventory(account(true))).toMatchObject({ status: 'unavailable' })
  flags(true)
  list.mockRejectedValue(new Error('unreachable'))
  expect(await loadRemoteDesktopInventory(account(true))).toMatchObject({ status: 'unavailable' })
})
