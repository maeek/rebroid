import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { searchText, type SearchUser } from '../source'
import { virtualMachinesSource } from './virtual-machines'
import type { HostReadStatus, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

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
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: vi.fn() }
}))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

const account = (isPlatformAdmin: boolean, view = true) =>
  ({ ownerUserId: 'anna', isPlatformAdmin, permissions: { 'virtual-machines:view': view } }) as unknown as SearchUser

const lab: Partial<HostReadStatus> = { hostId: 'lab', name: 'Lab host', state: 'connected', available: true }
const machine: Partial<VirtualMachineSummary> = {
  hostId: 'lab',
  uuid: 'uuid-1',
  name: 'vm-1',
  displayName: 'Build server',
  state: 'running',
  stateReason: 'booted',
  icon: null,
  osIcon: 'ubuntu',
  ownerUserId: 'jan',
  tags: ['ci'],
  note: 'Nightly'
}
const answer = (hosts: Partial<HostReadStatus>[], machines: Partial<VirtualMachineSummary>[]) =>
  vi
    .mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true })
    .mockResolvedValue({ hosts, machines })
const read = async (user = account(true)) => virtualMachinesSource.read(user, await searchText())

beforeEach(() => {
  features.on = true
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  answer([lab], [machine])
})

it('reads every machine for an administrator and only the owned ones for anyone else', async () => {
  await read(account(true))
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  await read(account(false))
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'owner' })
})

it('reports a host that was never read as incomplete, but not one that is disabled or has no agent yet', async () => {
  answer([lab, { hostId: 'away', name: 'Away', state: 'unreachable', available: false, stale: false }], [machine])
  await expect(read()).rejects.toMatchObject({ candidates: [{ title: 'Build server' }] })

  for (const state of ['disabled', 'not-enrolled'] as const) {
    answer([lab, { hostId: 'spare', name: 'Spare', state, available: false, stale: false }], [machine])
    await expect(read()).resolves.toHaveLength(1)
  }
})
