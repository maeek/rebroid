import { beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { listRecentContainerWorkspaces } from './container-workspace-entries'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const features = vi.hoisted(() => ({ on: true }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({
  readWhileOn: (_key: string, read: () => unknown, off: unknown) => (features.on ? read() : off)
}))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('@/server/users/owner-display-names', () => ({
  getVisibleOwnerDisplayNames: () => new Map([['bob', 'Bob Reed']]),
  getOwnerDisplayName: (names: Map<string, string>, id: string) => names.get(id)
}))

type User = Parameters<typeof listRecentContainerWorkspaces>[0]
const account = ({ view = true, isPlatformAdmin = false } = {}) =>
  ({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: { 'container-workspaces:view': view }
  }) as unknown as User
const visits = [
  { id: 'container:code', openedAt: 200 },
  { id: 'container:deleted', openedAt: 150 },
  { id: 'phone', openedAt: 100 }
]
const list = vi.mocked(containerWorkspacesClient.list)
const code = { id: 'code', name: 'VS Code', ownerUserId: 'anna', image: { id: 'vscode' }, pull: null, problem: null }
const answer = (change: Partial<ContainerWorkspace>) =>
  list.mockResolvedValue({ workspaces: [{ ...code, stopsAt: null, ...change } as ContainerWorkspace] })

beforeEach(() => {
  features.on = true
  list.mockReset()
  answer({ state: 'running' })
})

it('lists the visited ones that are still there, with what they run and do', async () => {
  expect(await listRecentContainerWorkspaces(account(), visits)).toEqual([
    {
      id: 'container:code',
      name: 'VS Code',
      openedAt: 200,
      href: '/machines/containers/code',
      status: 'running',
      statusKey: null,
      displaySize: expect.anything(),
      ownerDisplayName: null,
      workspace: { imageId: 'vscode', condition: 'running', canViewScreen: false },
      machine: {
        kind: 'container',
        target: expect.objectContaining({ id: 'code', state: 'running' }),
        abilities: expect.objectContaining({ view: true, operate: false, open: false })
      }
    }
  ])
  expect(list).toHaveBeenCalledWith({ userId: 'anna', scope: 'owner' })
})

it('lets the account see the screens of its own containers only, and with the permission', async () => {
  const screens = async (user: User) => (await listRecentContainerWorkspaces(user, visits))[0].workspace?.canViewScreen
  expect(await screens(account({ isPlatformAdmin: true }))).toBe(true)
  expect(await screens(account())).toBe(false)
  answer({ state: 'running', ownerUserId: 'bob' })
  expect(await screens(account({ isPlatformAdmin: true }))).toBe(false)
})

it('counts neither a stopped nor an unknown one as running, and names a foreign owner to administrators', async () => {
  answer({ state: 'stopped' })
  expect((await listRecentContainerWorkspaces(account(), visits))[0].status).toBe('stopped')
  answer({ state: 'unknown', ownerUserId: 'bob' })
  const [entry] = await listRecentContainerWorkspaces(account({ isPlatformAdmin: true }), visits)
  expect(entry).toMatchObject({ status: undefined, ownerDisplayName: 'Bob Reed' })
})

it('asks nothing without a visit or the permission', async () => {
  expect(await listRecentContainerWorkspaces(account(), [visits[2]])).toEqual([])
  expect(await listRecentContainerWorkspaces(account({ view: false }), visits)).toEqual([])
  expect(list).not.toHaveBeenCalled()
})

it('leaves them out while the feature is off and when the read fails', async () => {
  list.mockRejectedValue(new Error('unreachable'))
  expect(await listRecentContainerWorkspaces(account(), visits)).toEqual([])
  features.on = false
  expect(await listRecentContainerWorkspaces(account(), visits)).toEqual([])
})
