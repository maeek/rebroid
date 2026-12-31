import { expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { orchestratorAutomationsClient } from './client'
import * as query from './workflow-trace-query'
import type { PermissionId } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { getRun: vi.fn() } }))

const { signal } = new AbortController()
const reads: Record<string, { read: () => Promise<unknown>; needs: PermissionId[]; automationId?: string }> = {
  'a workflow trace': {
    read: () => query.readWorkflowTraceRun('workflow', 'run', signal),
    needs: ['automations:manage']
  },
  'a run on an external device': {
    read: () => query.readExternalWorkflowRun('workflow', 'run', 'attachment', signal),
    needs: ['automations:run', 'devices:use-external']
  },
  'the status of a run': { read: () => query.readRunStatus('run', signal), needs: ['automations:run'] },
  'a step tried on a device': {
    read: () => query.readStepTrialRun('run', signal),
    needs: ['automations:manage', 'automations:run'],
    automationId: 'ephemeral-step-1'
  }
}

it.each(Object.entries(reads))(
  'reads %s only for an account that may',
  async (_name, { read, needs, automationId = 'workflow' }) => {
    const everything: PermissionId[] = ['automations:manage', 'automations:run', 'devices:use-external']
    const signIn = (permissions: PermissionId[]) =>
      vi.mocked(getCurrentUserContext).mockResolvedValue({
        ownerUserId: 'owner',
        permissions: Object.fromEntries(permissions.map(permission => [permission, true]))
      } as Awaited<ReturnType<typeof getCurrentUserContext>>)
    vi.mocked(orchestratorAutomationsClient.getRun).mockResolvedValue({
      id: 'run',
      automationId,
      targetKind: 'external',
      targetAttachmentId: 'attachment'
    } as Awaited<ReturnType<typeof orchestratorAutomationsClient.getRun>>)

    for (const missing of needs) {
      signIn(everything.filter(permission => permission !== missing))
      await expect(read()).rejects.toMatchObject({ code: 'not_found' })
    }
    expect(orchestratorAutomationsClient.getRun).not.toHaveBeenCalled()
    signIn(everything)
    await expect(read()).resolves.toMatchObject({ id: 'run' })
  }
)
