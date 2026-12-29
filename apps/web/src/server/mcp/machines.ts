import { workflowTargetSchema, type WorkflowTargetRef } from '@rebroid/core/automation/targets'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { z } from 'zod'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { tokenMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import {
  listExternalWorkflowDevices,
  readVisibleContainerWorkspaces,
  readVisibleVirtualMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readWhileOn } from '@/server/orchestrator/features'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { defineTool, json } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

export const machineField = workflowTargetSchema.describe('The machine: its `target` from list_machines.')

/** The machine as an audit entry names it. */
export const named = (target: WorkflowTargetRef) => ({
  targetKind: target.kind,
  ...(target.kind === 'virtual-machine' && { targetHostId: target.hostId, targetDeviceId: target.uuid }),
  ...(target.kind === 'container' && { targetDeviceId: target.name }),
  ...((target.kind === 'device' || target.kind === 'container-workspace') && { targetDeviceId: target.id })
})

type Machine = { name: string; state?: string; type: WorkflowTargetOffer; target: WorkflowTargetRef }

const readDevices = async (actor: ApiTokenActor): Promise<Machine[]> =>
  (await listApplicationGallery(actor))
    .filter(({ ownerUserId, status }) => ownerUserId === actor.ownerUserId && !status.startsWith('remov'))
    .map(({ id, name, status }) => ({ name, state: status, type: 'device', target: { kind: 'device', id } }))

const readExternalDevices = async (actor: ApiTokenActor): Promise<Machine[]> =>
  (await listExternalWorkflowDevices(actor)).map(({ id, name, connection }) => ({
    name,
    state: connection.state,
    type: 'external-device',
    target: { kind: 'device', id }
  }))

/** The list, or an error where the read hides that it failed. */
const unlessUnread = <List>(list: List | null) => {
  if (list === null) throw new Error('The list could not be read.')
  return list
}

/** Only the machines of the account, also for an administrator, since steps run on no others. */
const readVirtualMachines = async (actor: ApiTokenActor): Promise<Machine[]> =>
  unlessUnread(await readVisibleVirtualMachines(actor))
    .machines.filter(({ ownerUserId }) => ownerUserId === actor.ownerUserId)
    .map(machine => ({
      name: virtualMachineName(machine),
      state: machine.state,
      type: 'virtual-machine',
      target: { kind: 'virtual-machine', hostId: machine.hostId, uuid: machine.uuid.toLowerCase() }
    }))

const readContainerWorkspaces = async (actor: ApiTokenActor): Promise<Machine[]> =>
  unlessUnread(await readVisibleContainerWorkspaces(actor))
    .filter(({ ownerUserId }) => ownerUserId === actor.ownerUserId)
    .map(({ id, name, state }) => ({
      name,
      state,
      type: 'container-workspace',
      target: { kind: 'container-workspace', id }
    }))

const readContainers = async (): Promise<Machine[]> =>
  (await readWhileOn('feature.docker', () => orchestratorPlatformClient.listWorkflowContainers(), [])).map(
    ({ name }) => ({ name, type: 'container', target: { kind: 'container', name } })
  )

/** The machines that the token may use, and the types of machine that could not be read. */
const readMachines = async (actor: ApiTokenActor) => {
  const reads: [WorkflowTargetOffer, () => Promise<Machine[]>][] = [
    ['device', () => readDevices(actor)],
    ['external-device', () => readExternalDevices(actor)],
    ['virtual-machine', () => readVirtualMachines(actor)],
    ['container-workspace', () => readContainerWorkspaces(actor)],
    ['container', readContainers]
  ]
  const unread: WorkflowTargetOffer[] = []
  const machines = await Promise.all(
    reads.map(async ([type, read]) => {
      const kind = type === 'external-device' ? 'device' : type
      if (!mayUseTargetKind(actor, kind) || !tokenMayUseKind(actor, kind)) return []
      try {
        return await read()
      } catch (error) {
        unstable_rethrow(error)
        unread.push(type)
        return []
      }
    })
  )
  return { machines: machines.flat(), unread }
}

/** An external device is used over the connection that a person verified, which the assistant does not have to know. */
export const connectedMachine = async (actor: ApiTokenActor, target: WorkflowTargetRef) => {
  if (target.kind !== 'device') return { target }
  const external = (await listExternalWorkflowDevices(actor)).find(({ id }) => id === target.id)
  if (!external) return { targetDeviceId: target.id }
  const { connection } = await externalDeviceClient.get(external.id, {
    userId: actor.ownerUserId,
    administrator: actor.isPlatformAdmin
  })
  return { targetDeviceId: target.id, attachmentId: connection.attachmentId ?? undefined }
}

export const listMachines = defineTool({
  name: 'list_machines',
  title: 'List machines',
  description:
    'Lists the Android devices, virtual machines and containers that you may use, with their state. Pass `target` to the other tools and `type` to list_steps.',
  input: z.strictObject({}),
  hints: { readOnly: true },
  run: async (_, { actor }) => {
    const { machines, unread } = await readMachines(actor)
    return json({ machines, ...(unread.length > 0 && { couldNotRead: unread }) })
  }
})
