import { beforeEach, expect, it, vi } from 'vitest'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { searchText, type SearchUser } from '../source'
import { remoteDesktopsSource } from './remote-desktops'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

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
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

const account = (isPlatformAdmin: boolean, view = true) =>
  ({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: { 'remote-desktops:view': view }
  }) as unknown as SearchUser
const desktop = {
  id: 'desktop-1',
  name: 'Office PC',
  protocol: 'rdp',
  host: '2001:db8::1',
  port: 3389,
  ownerUserId: 'jan'
} as RemoteDesktop
const list = vi.mocked(remoteDesktopsClient.list)
const read = async (user = account(true)) => remoteDesktopsSource.read(user, await searchText())

beforeEach(() => {
  features.on = true
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  list.mockReset().mockResolvedValue({ remoteDesktops: [desktop], available: true })
})

it('describes a remote desktop by how it is reached and links its page, without a state', async () => {
  expect(await read()).toEqual([
    {
      area: 'Remote desktops',
      id: 'desktop-1',
      title: 'Office PC',
      href: '/machines/remote/desktop-1',
      artwork: { kind: 'machine', icon: null },
      detail: 'RDP · [2001:db8::1]:3389',
      fields: [
        ['Address', '[2001:db8::1]:3389'],
        ['Owner', 'Jan']
      ]
    }
  ])
})

it('reads every one for an administrator and only the owned ones for anyone else', async () => {
  await read(account(true))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  await read(account(false))
  expect(list).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('needs the permission to see them, and reads nothing while the feature is off', async () => {
  expect(remoteDesktopsSource.allowed(account(false))).toBe(true)
  expect(remoteDesktopsSource.allowed(account(false, false))).toBe(false)
  features.on = false
  expect(await read()).toEqual([])
  expect(list).not.toHaveBeenCalled()
})
