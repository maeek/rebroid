import { describe, expect, it, vi } from 'vitest'
import { listActiveWorkflowRuns } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { listWorkflowMachines } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadActiveWorkflowRuns } from './page-data.server'

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('Not found')
  }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', () => ({ listWorkflowMachines: vi.fn() }))
vi.mock('@/server/orchestrator/automations/active-workflow-runs-query', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/automations/active-workflow-runs-query')>()),
  listActiveWorkflowRuns: vi.fn()
}))

const user = {
  ownerUserId: 'owner',
  permissions: { 'automations:manage': true }
} as Awaited<ReturnType<typeof getCurrentUserContext>>

describe('active workflow run page data', () => {
  it('checks both permissions before reading runs or apps', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user)

    await expect(loadActiveWorkflowRuns()).rejects.toThrow('Not found')
    expect(listActiveWorkflowRuns).not.toHaveBeenCalled()
    expect(listWorkflowMachines).not.toHaveBeenCalled()
  })

  it('loads the account’s active runs and returns names only for their targets', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user,
      permissions: { ...user.permissions, 'automations:run': true }
    })
    vi.mocked(listActiveWorkflowRuns).mockResolvedValue([
      {
        id: 'run',
        automationId: 'workflow',
        workflowName: 'Inventory',
        targetDeviceId: 'target',
        targetKind: 'managed',
        status: 'queued',
        createdAt: '2026-11-12T12:00:00Z'
      },
      {
        id: 'vm-run',
        automationId: 'workflow',
        workflowName: 'Restart',
        targetDeviceId: 'uuid',
        targetKind: 'virtual-machine',
        targetHostId: 'lab',
        status: 'running',
        createdAt: '2026-11-12T12:00:00Z'
      }
    ])
    const scanner = { kind: 'managed' as const, id: 'target', name: 'Warehouse scanner' }
    const server = { kind: 'virtual-machine' as const, hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }
    vi.mocked(listWorkflowMachines).mockResolvedValue([
      scanner,
      { kind: 'managed', id: 'other', name: 'Other app' },
      server,
      { ...server, hostId: 'attic', name: 'Other server' }
    ])

    const { targets } = await loadActiveWorkflowRuns()
    expect(targets).toEqual([scanner, server])
    expect(listActiveWorkflowRuns).toHaveBeenCalledWith('owner')
  })
})
