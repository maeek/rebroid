import { expect, it, vi } from 'vitest'
import { readWorkflowRunTargets } from '@/server/orchestrator/automations/run-targets'
import { GET } from './route'

vi.mock('@/server/orchestrator/automations/run-targets', () => ({ readWorkflowRunTargets: vi.fn() }))

it.each([
  ['?type=docker', { type: 'docker' }],
  ['?workflow=nightly', { workflowId: 'nightly' }],
  ['?type=toaster', {}],
  ['', {}]
])('reads the machines that %j asks for', async (query, wanted) => {
  vi.mocked(readWorkflowRunTargets).mockResolvedValue({ workflows: [], targets: [], missing: {} })
  const response = await GET(new Request(`https://rebroid.test/api/bff/automations/run-targets${query}`))
  expect(response.status).toBe(200)
  expect(readWorkflowRunTargets).toHaveBeenLastCalledWith(wanted)
})
