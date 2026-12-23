import { expect, it, vi } from 'vitest'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { GET } from './route'

vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listRunnableOptions: vi.fn() }
}))

it.each([
  ['', ['tap', 'log']],
  ['?type=virtual-machine', ['start']]
])('lists the workflows for one type of machine, a device when none is named (%s)', async (query, expected) => {
  vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({ ownerUserId: 'owner' })
  vi.mocked(orchestratorAutomationsClient.listRunnableOptions, { partial: true, deep: true }).mockResolvedValue([
    { id: 'tap', machineInputs: [{ key: 'machine', type: 'android' }] },
    { id: 'start', machineInputs: [{ key: 'machine', type: 'virtual-machine' }] },
    { id: 'log', machineInputs: [{ key: 'machine', type: 'android' }] }
  ])
  const body = (await (
    await GET(new Request(`http://localhost/api/bff/automations/runnable-options${query}`))
  ).json()) as { data: { id: string }[] }
  expect(body.data.map(({ id }) => id)).toEqual(expected)
})
