import { resolveRuntimeImageMetadata } from '@rebroid/core/android/redroid-runtime'
import { workflowTargetSchema, type WorkflowTargetRef } from '@rebroid/core/automation/targets'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { z } from 'zod'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { assistantMay, assistantMayUseTarget } from '@/server/orchestrator/automations/assistant-rules'
import { readBusyMachines } from '@/server/orchestrator/automations/busy-machines-query'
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
import { machineTarget, runMachine, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { defineTool, json } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

export const machineField = workflowTargetSchema.describe('The machine: its `target` from list_machines.')

type Machine = {
  name: string
  state?: string
  type: WorkflowTargetOffer
  target: WorkflowTargetRef
  /** What helps to choose one, as far as the lists say it. What is not known is left out. */
  androidVersion?: string
  screen?: string
  app?: string
  model?: string
  os?: string
  host?: string
  /** The state is the last known one, because the host is away. */
  stale?: true
}

const sizeOf = (size: { width: number; height: number } | null | undefined) =>
  size ? `${size.width}x${size.height}` : undefined

const readDevices = async (actor: ApiTokenActor): Promise<Machine[]> =>
  (await listApplicationGallery(actor))
    .filter(({ ownerUserId, status }) => ownerUserId === actor.ownerUserId && !status.startsWith('remov'))
    .map(({ id, name, status, containerImage, displaySize, apkLabel, apkPackageName }) => ({
      name,
      state: status,
      type: 'device',
      target: { kind: 'device', id },
      androidVersion: resolveRuntimeImageMetadata({ image: containerImage }).metadata.androidVersion ?? undefined,
      screen: sizeOf(displaySize),
      app: [apkLabel, apkPackageName && `(${apkPackageName})`].filter(Boolean).join(' ') || undefined
    }))

const readExternalDevices = async (actor: ApiTokenActor): Promise<Machine[]> =>
  (await listExternalWorkflowDevices(actor)).map(({ id, name, connection }) => ({
    name,
    state: connection.state,
    type: 'external-device',
    target: { kind: 'device', id },
    androidVersion: connection.profile?.androidRelease,
    screen: sizeOf(connection.displaySize),
    model: connection.profile && `${connection.profile.manufacturer} ${connection.profile.model}`
  }))

/** The list, or an error where the read hides that it failed. */
const unlessUnread = <List>(list: List | null) => {
  if (list === null) throw new Error('The list could not be read.')
  return list
}

/** Only the machines of the account, also for an administrator, since steps run on no others. */
const readVirtualMachines = async (actor: ApiTokenActor): Promise<Machine[]> => {
  const { hosts, machines } = unlessUnread(await readVisibleVirtualMachines(actor))
  const hostById = new Map(hosts.map(host => [host.hostId, host]))
  return machines
    .filter(({ ownerUserId }) => ownerUserId === actor.ownerUserId)
    .map(machine => {
      const host = hostById.get(machine.hostId)
      return {
        name: virtualMachineName(machine),
        state: machine.state,
        type: 'virtual-machine',
        target: { kind: 'virtual-machine', hostId: machine.hostId, uuid: machine.uuid.toLowerCase() },
        os: machine.osIcon ?? undefined,
        host: host?.name,
        ...(host?.stale && { stale: true })
      }
    })
}

const readContainerWorkspaces = async (actor: ApiTokenActor): Promise<Machine[]> =>
  unlessUnread(await readVisibleContainerWorkspaces(actor))
    .filter(({ ownerUserId }) => ownerUserId === actor.ownerUserId)
    .map(({ id, name, state, image }) => ({
      name,
      state,
      type: 'container-workspace',
      target: { kind: 'container-workspace', id },
      app: image.name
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
      if (!assistantMayUseTarget(actor.scopes, type)) return []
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

/** What holds each machine that is in a run, by its target. Null when that could not be read. */
const readRuns = async ({ scopes }: ApiTokenActor) => {
  try {
    const busy = await readBusyMachines('api')
    const namesWorkflows = assistantMay(scopes, 'workflow.read')
    return new Map(
      busy.map(({ run, ...machine }) => [
        workflowTargetKey(machineTarget(runMachine(machine))),
        {
          by: run?.driver ?? 'another account',
          ...(namesWorkflows && run?.workflowName && { workflow: run.workflowName })
        }
      ])
    )
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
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
    'Lists the Android devices, virtual machines and containers that you may use, with their state. `busy` says what runs on a machine now, so that nothing else can use it. Pass `target` to the other tools and `type` to list_steps.',
  input: z.strictObject({}),
  hints: { readOnly: true },
  run: async (_, { actor }) => {
    const [{ machines, unread }, runs] = await Promise.all([readMachines(actor), readRuns(actor)])
    return json({
      machines: machines.map(machine => ({ ...machine, busy: runs?.get(workflowTargetKey(machine.target)) })),
      ...(unread.length > 0 && { couldNotRead: unread }),
      ...(!runs && { couldNotReadRuns: true })
    })
  }
})
