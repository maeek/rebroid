import { expect, it, vi } from 'vitest'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { GET } from './route'

vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/run-history-search', () => ({ searchWorkflowRunHistory: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))

it('reads further runs of a container with the longest name there can be', async () => {
  vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({ ownerUserId: 'owner' })
  vi.mocked(searchWorkflowRunHistory, { partial: true }).mockResolvedValue({ items: [] })
  const read = (name: string) =>
    GET(new Request(`http://localhost/run-history?cursor=c1&targetHostId=container-engine&targetDeviceId=${name}`))
  const name = 'c'.repeat(255)
  expect((await read(name)).status).toBe(200)
  expect(searchWorkflowRunHistory).toHaveBeenCalledWith(
    { ownerUserId: 'owner' },
    undefined,
    expect.objectContaining({ targetDeviceId: name, targetHostId: 'container-engine' })
  )
  expect((await read(`${name}c`)).status).toBe(400)
})
