import { expect, it } from 'vitest'
import { bulkDeviceTargets } from './apps-list-selection'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

const app = (id: string, overrides: Partial<AppGalleryItem> = {}): AppGalleryItem =>
  ({
    id,
    name: id,
    running: false,
    status: 'stopped',
    ownerUserId: 'owner-1',
    ...overrides
  }) as unknown as AppGalleryItem

const apps = [
  app('running-owned', { running: true, status: 'running' }),
  app('running-other', { running: true, status: 'running', ownerUserId: 'owner-2' }),
  app('removing-owned', { running: true, status: 'removing' }),
  app('stopped-owned'),
  app('failed-owned', { status: 'error' }),
  app('provisioning-owned', { status: 'provisioning' }),
  app('stopped-other', { ownerUserId: 'owner-2' })
]
const targets = (allowed: boolean, selectedIds = new Set(apps.map(({ id }) => id))) => {
  const {
    start,
    stop,
    delete: remove
  } = bulkDeviceTargets({
    apps,
    selectedIds,
    currentOwnerUserId: 'owner-1',
    canStart: allowed,
    canStop: allowed,
    canDelete: allowed
  })
  return [start, stop, remove].map(list => list.map(({ id }) => id))
}

it('starts and stops only the devices of the account that are in the right state, and deletes any other', () => {
  expect(targets(true)).toEqual([
    ['stopped-owned', 'failed-owned'],
    ['running-owned'],
    ['running-owned', 'running-other', 'stopped-owned', 'failed-owned', 'provisioning-owned', 'stopped-other']
  ])
})

it('leaves out devices that are not selected and actions the account may not run', () => {
  expect(targets(true, new Set(['running-owned']))).toEqual([[], ['running-owned'], ['running-owned']])
  expect(targets(false)).toEqual([[], [], []])
})
