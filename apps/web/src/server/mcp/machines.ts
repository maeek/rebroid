import { resolveRuntimeImageMetadata } from '@rebroid/core/android/redroid-runtime'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { z } from 'zod'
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
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { machineTarget, runMachine, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { machineIdOf, machineOfId } from './machine-id'
import { machineNamed, readDeviceRows, unlessUnread, unreadHosts } from './machine-names'
import { readAnswer } from './read-answer'
import { asRead } from './render'
import { countField, defineTool, detailField, text, textField } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

export const machineField = textField().describe('Name or id from list_machines.')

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
  (await readDeviceRows(actor))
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

/** Only the machines of the account, also for an administrator, since steps run on no others. */
const readVirtualMachines = async (actor: ApiTokenActor, unread: string[]): Promise<Machine[]> => {
  const { hosts, machines } = unlessUnread(await readVisibleVirtualMachines(actor))
  unread.push(...unreadHosts(hosts))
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

const readContainers = async (unread: string[]): Promise<Machine[]> => {
  const { containers, failure } = await readWhileOn(
    'feature.docker',
    () => orchestratorPlatformClient.listWorkflowContainers(),
    { containers: [], failure: null }
  )
  if (failure !== null) unread.push('container')
  return containers.map(({ name, hostId, hostName }) => ({
    name,
    type: 'container',
    target: { kind: 'container', name, ...(!isLocalDockerHost(hostId) && { hostId }) },
    ...(hostName !== null && { host: hostName })
  }))
}

/** The machines that the token may use, and those that could not be read. */
const readMachines = async (actor: ApiTokenActor) => {
  const unread: string[] = []
  const reads: [WorkflowTargetOffer, () => Promise<Machine[]>][] = [
    ['device', () => readDevices(actor)],
    ['external-device', () => readExternalDevices(actor)],
    ['virtual-machine', () => readVirtualMachines(actor, unread)],
    ['container-workspace', () => readContainerWorkspaces(actor)],
    ['container', () => readContainers(unread)]
  ]
  const machines = await Promise.all(
    reads.map(async ([type, read]) => {
      const kind = type === 'external-device' ? 'device' : type
      if (!mayUseTargetKind(actor, kind) || !tokenMayUseKind(actor, kind)) return []
      if (!assistantMayUseTarget(actor, type)) return []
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
const readRuns = async (actor: ApiTokenActor) => {
  try {
    const busy = await readBusyMachines('api')
    const namesWorkflows = assistantMay(actor, 'workflow.read')
    return new Map(
      busy.map(({ run, ...machine }) => [
        workflowTargetKey(machineTarget(runMachine(machine))),
        [run?.driver ?? 'another account', ...(namesWorkflows && run?.workflowName ? [run.workflowName] : [])].join(
          ': '
        )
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

/** The machine that a tool is told by its name or id, among those that the token may use. */
export const usableMachine = async (actor: ApiTokenActor, wanted: string) => {
  // The checks of the run refuse one that the token may not use.
  const known = machineOfId(wanted)
  if (known) return known
  const { machines, unread } = await readMachines(actor)
  return machineNamed(machines, wanted, unread).target
}

/** What a model needs to choose a machine. It uses the name after that, so an id is there only to tell two apart. */
const shortFields = ['name', 'type', 'state', 'stale', 'busy', 'os', 'androidVersion', 'app']

export const listMachines = defineTool({
  name: 'list_machines',
  title: 'List machines',
  description:
    'The Android devices, virtual machines and containers that you can use. `busy` is what runs on one now, so that nothing else can use it. Tools take the `name`, list_steps the `type`.',
  input: z.strictObject({
    search: textField().optional(),
    after: countField.optional(),
    detail: detailField
  }),
  hints: { readOnly: true },
  run: async ({ search, after, detail }, { actor }) => {
    const [{ machines, unread }, runs] = await Promise.all([readMachines(actor), readRuns(actor)])
    const names = new Set(machines.map(({ name }) => asRead(name)))
    const items = machines.map(({ target, ...machine }) => ({
      ...machine,
      busy: runs?.get(workflowTargetKey(target)),
      id: machineIdOf(target)
    }))
    const answer = {
      items,
      total: items.length,
      ...(unread.length > 0 && { couldNotRead: unread }),
      ...(!runs && { couldNotReadWhatIsBusy: true })
    }
    const namesSayEnough = names.size === machines.length && unread.length === 0
    const short = namesSayEnough ? shortFields : [...shortFields, 'id']
    return text(readAnswer(answer, { detail, short, search, after, limit: 50, moreWith: 'detail "full"' }))
  }
})
