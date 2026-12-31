import { beforeEach, expect, it, vi } from 'vitest'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { searchText, type SearchUser } from '../source'
import { containerWorkspacesSource } from './container-workspaces'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const features = vi.hoisted(() => ({ on: true }))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/orchestrator/features', () => ({
  readWhileOn: (_key: string, read: () => unknown, off: unknown) => (features.on ? read() : off)
}))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

const account = (isPlatformAdmin: boolean, view = true) =>
  ({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: { 'container-workspaces:view': view }
  }) as unknown as SearchUser

const workspace = {
  id: 'workspace-1',
  name: 'Research',
  ownerUserId: 'jan',
  state: 'running',
  template: { id: 'template-1', name: 'Safe browser' },
  image: { id: 'browser', name: 'Chromium' },
  pull: null,
  problem: null,
  stopsAt: null
} as ContainerWorkspace
const list = vi.mocked(containerWorkspacesClient.list)
const read = async (user = account(true)) => containerWorkspacesSource.read(user, await searchText())

beforeEach(() => {
  features.on = true
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  list.mockReset().mockResolvedValue({ workspaces: [workspace] })
})

it('reads every container for an administrator and only the owned ones for anyone else', async () => {
  await read(account(true))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  await read(account(false))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('reads nothing while the feature is off', async () => {
  features.on = false

  expect(await read()).toEqual([])
  expect(list).not.toHaveBeenCalled()
})
