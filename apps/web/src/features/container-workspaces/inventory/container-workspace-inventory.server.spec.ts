import { beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { previewWorkspace } from '../preview-data'
import { loadContainerWorkspaceInventory } from './container-workspace-inventory.server'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

type User = Parameters<typeof loadContainerWorkspaceInventory>[0]
const account = (isPlatformAdmin: boolean, view = true) =>
  ({ ownerUserId: 'anna', isPlatformAdmin, permissions: { 'container-workspaces:view': view } }) as unknown as User
const flags = (effective: boolean) =>
  vi
    .mocked(loadFeatureFlags)
    .mockResolvedValue({ features: [{ key: 'feature.container-workspaces', effective }] } as never)
const list = vi.mocked(containerWorkspacesClient.list)

beforeEach(() => {
  flags(true)
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  list.mockReset().mockResolvedValue({ workspaces: [{ ...previewWorkspace, ownerUserId: 'jan' }] })
})

it('says nothing to an account without access or while the feature is off', async () => {
  expect(await loadContainerWorkspaceInventory(account(false, false))).toEqual({ status: 'hidden' })
  flags(false)
  expect(await loadContainerWorkspaceInventory(account(true))).toEqual({ status: 'hidden' })
  expect(list).not.toHaveBeenCalled()
})

it('reads every container for an administrator and the own ones for anyone else', async () => {
  expect(await loadContainerWorkspaceInventory(account(true))).toMatchObject({
    status: 'ready',
    abilities: { create: true },
    list: { workspaces: [{ name: 'Research browser' }] },
    ownerNames: { jan: 'Jan' }
  })
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })

  expect(await loadContainerWorkspaceInventory(account(false))).toMatchObject({ abilities: { create: false } })
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('is unavailable, not hidden, when the features or the containers could not be read', async () => {
  vi.mocked(loadFeatureFlags).mockResolvedValue(null)
  expect(await loadContainerWorkspaceInventory(account(true))).toMatchObject({ status: 'unavailable' })
  expect(list).not.toHaveBeenCalled()

  flags(true)
  list.mockRejectedValue(new Error('unreachable'))
  expect(await loadContainerWorkspaceInventory(account(true))).toMatchObject({ status: 'unavailable' })
})
