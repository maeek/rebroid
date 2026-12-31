'use server'

import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { routeResourceId } from '@/server/http/route-input'
import { orchestratorAutomationsClient } from '../../automations/client'
import { authorizeAdminChange } from '../admin-change'
import { orchestratorVirtualMachinesClient } from '../client'

/**
 * Stops the workflow that uses a virtual machine, for an administrator who needs its console. Owners stop their runs
 * themselves. Answers whether there was one: it can end by itself just before.
 */
export const stopMachineWorkflowAction = serverAction({
  access: authorizeAdminChange,
  input: z.strictObject({ hostId: routeResourceId, uuid: z.uuid() }),
  run: async ({ hostId, uuid }, { caller, admin }) => {
    const { machine } = await orchestratorVirtualMachinesClient.getMachine(caller, hostId, uuid)
    const { ownerUserId } = machine
    if (!ownerUserId) return { stopped: false }
    const run = (await orchestratorAutomationsClient.listActiveRuns(ownerUserId)).find(
      ({ targetKind, targetHostId, targetDeviceId }) =>
        targetKind === 'virtual-machine' && targetHostId === machine.hostId && targetDeviceId === machine.uuid
    )
    if (!run) return { stopped: false }
    await orchestratorAutomationsClient.cancelRun(ownerUserId, run.id)
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'virtual_machine',
      action: 'virtual_machine.workflow_stop',
      resourceType: 'virtual_machine',
      resourceId: `${hostId}/${uuid}`,
      resourceLabel: machine.displayName ?? machine.name,
      details: { hostId, runId: run.id, workflowOwnerUserId: ownerUserId }
    })
    return { stopped: true }
  },
  failure: 'The workflow could not be stopped.',
  logLabel: 'Stop workflow of a virtual machine failed'
})
