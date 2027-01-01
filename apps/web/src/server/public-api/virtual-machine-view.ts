import { virtualMachineTargetSchema } from '@rebroid/core/automation/targets'
import { machineSummarySchema } from '@rebroid/core/virtual-machines/machines'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { besidesMachineDetails, resource, scopedMethod } from './operation'
import type { ActionResult } from '@/shared/actions/action-result'
import type { HostReadStatus } from '@rebroid/core/virtual-machines/common'
import type { MachineSummary } from '@rebroid/core/virtual-machines/machines'

/** Reading machines, and creating, changing or deleting them. */
export const machines = resource('virtual-machines:read', 'virtual-machines:write')
/** Reading more than the list and the usage of machines. */
export const readDetails = scopedMethod('GET', 'virtual-machines:read', besidesMachineDetails)
/** What is done with a machine that stays as it is: its power and its snapshots. */
export const use = {
  post: scopedMethod('POST', 'virtual-machines:use'),
  delete: scopedMethod('DELETE', 'virtual-machines:use')
}

/** The path of one machine, which is known by its host and its libvirt UUID together. */
export const machinePath = '/virtual-machines/{hostId}/{uuid}'
export const refOf = ({ params }: { params: Record<string, string> }) => ({ hostId: params.hostId, uuid: params.uuid })

const summary = machineSummarySchema.shape

/** What the list has always answered with. */
const listed = {
  target: virtualMachineTargetSchema.meta({
    description: 'Names the machine in a run, a schedule, a webhook listener or a shortcut.'
  }),
  name: z.string(),
  state: summary.state,
  hostName: z.string(),
  stale: z.boolean().meta({ description: 'The state is the last known one, because the host is not connected now.' })
}
const settings = {
  vcpus: summary.vcpus,
  memoryBytes: summary.memoryBytes,
  autostart: summary.autostart,
  restartNeeded: summary.restartNeeded,
  ownerUserId: summary.ownerUserId,
  tags: summary.tags
}

export const machineListItem = z.object({ ...listed, ...settings })
export type MachineListItem = z.output<typeof machineListItem>

export const machineView = machineListItem.extend({
  libvirtName: summary.name,
  stateReason: summary.stateReason,
  firmware: summary.firmware,
  persistent: summary.persistent,
  note: summary.note,
  icon: summary.icon,
  color: summary.color
})

/** A machine as the public API names it, for both of the shapes above. */
export const viewOf = ({ hostId, uuid, name, ...machine }: MachineSummary, host: HostReadStatus | undefined) => ({
  ...machine,
  target: { kind: 'virtual-machine' as const, hostId, uuid: uuid.toLowerCase() },
  name: virtualMachineName({ name, displayName: machine.displayName }),
  libvirtName: name,
  hostName: host?.name ?? hostId,
  stale: host?.stale ?? true
})

const longestRefusal = 2_000

/**
 * The data of an action of the console. A form shows each refused part next to its field; a program gets them in the
 * message, because without them it cannot know what to change.
 */
export const resultOf = async <T>(result: Promise<ActionResult<T>>) => {
  const answer = await result
  if (answer.ok) return answer.data
  const { message, fieldErrors = {} } = answer.error
  const parts = Object.entries(fieldErrors).map(([field, problems]) => `${field}: ${problems.join(', ')}`)
  throw new PublicActionError([message, ...parts].join('\n').slice(0, longestRefusal), answer.error)
}

/** The machine as it is after an action of the console. */
export const machineAfter = async (
  result: Promise<ActionResult<{ host: HostReadStatus; machine: MachineSummary }>>
) => {
  const { host, machine } = await resultOf(result)
  return viewOf(machine, host)
}

export const done = z.object({ done: z.literal(true) })
/** For a change that has nothing to answer. */
export const doneAfter = async (result: Promise<ActionResult<void>>) => {
  await resultOf(result)
  return { done: true as const }
}
