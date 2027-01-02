import {
  containerTargetSchema,
  virtualMachineTargetSchema,
  workflowTargetSchema,
  type WorkflowTargetRef
} from '@rebroid/core/automation/targets'
import { z } from 'zod'

const virtualMachine = z.strictObject({ hostId: z.string(), uuid: z.string() })

/** The id of a machine in one text. A UUID of libvirt is only unique on its host, and a container goes by its name on its host. */
export const machineIdOf = (target: WorkflowTargetRef) => {
  if (target.kind === 'virtual-machine') return `${target.hostId}/${target.uuid}`
  if (target.kind !== 'container') return target.id
  return target.hostId === undefined ? `container/${target.name}` : `container/${target.hostId}/${target.name}`
}

/** The id of a machine that an answer names by an object, or nothing for any other object. */
export const machineIdIn = (value: object) => {
  const ref = 'kind' in value ? value : { kind: 'virtual-machine', ...virtualMachine.safeParse(value).data }
  const target = workflowTargetSchema.safeParse(ref)
  return target.success ? machineIdOf(target.data) : undefined
}

/** The machine of an id that says all about it. A UUID alone can be a device's or a container workspace's. */
export const machineOfId = (id: string): WorkflowTargetRef | undefined => {
  const slash = id.indexOf('/')
  if (slash < 0) return undefined
  const [before, after] = [id.slice(0, slash), id.slice(slash + 1)]
  const [name, hostId] = after.split('/').toReversed()
  const container = { kind: 'container', name, ...(hostId !== undefined && { hostId }) }
  return before === 'container'
    ? containerTargetSchema.safeParse(container).data
    : virtualMachineTargetSchema.safeParse({ kind: 'virtual-machine', hostId: before, uuid: after }).data
}
