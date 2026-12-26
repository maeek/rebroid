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

it('describes a container by its state and what it was made from and links its page', async () => {
  expect(await read()).toEqual([
    {
      area: 'Container workspaces',
      id: 'workspace-1',
      title: 'Research',
      href: '/machines/containers/workspace-1',
      artwork: { kind: 'container', imageId: 'browser' },
      detail: 'Running · Safe browser',
      state: 'Running',
      fields: [
        ['Image', 'Chromium'],
        ['Owner', 'Jan']
      ]
    }
  ])
})

it('reads every container for an administrator and only the owned ones for anyone else', async () => {
  await read(account(true))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  await read(account(false))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('is only for accounts that may see containers', () => {
  expect(containerWorkspacesSource.allowed(account(false))).toBe(true)
  expect(containerWorkspacesSource.allowed(account(false, false))).toBe(false)
  expect(containerWorkspacesSource.allowed(account(true, false))).toBe(true)
})

it('reads nothing while the feature is off', async () => {
  features.on = false

  expect(await read()).toEqual([])
  expect(list).not.toHaveBeenCalled()
})

it('reports what it knows as incomplete while the container engine does not answer', async () => {
  list.mockResolvedValue({
    workspaces: [{ ...workspace, state: 'unknown' }],
    unavailable: 'container_engine_unavailable'
  })

  await expect(read()).rejects.toMatchObject({ candidates: [{ title: 'Research', detail: 'Unknown · Safe browser' }] })
})

it('names the image of a container whose template was deleted', async () => {
  list.mockResolvedValue({ workspaces: [{ ...workspace, template: null }] })
  expect(await read()).toMatchObject([{ detail: 'Running · Chromium' }])
})
