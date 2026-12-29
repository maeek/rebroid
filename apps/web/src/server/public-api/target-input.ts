import {
  containerWorkspaceTargetSchema,
  virtualMachineTargetSchema,
  workflowTargetSchema
} from '@rebroid/core/automation/targets'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/**
 * How a request names its machine: in `target`, or as a device by its id alone. `target` comes last, because the
 * digest of a request that does not use it must stay what it was.
 */
export const oneMachineInput = {
  targetDeviceId: z.uuid().optional().describe('A device by its id. Send either this or target.'),
  target: workflowTargetSchema
    .optional()
    .describe(
      'A device, a virtual machine or a container workspace, which the console calls a container. The API does not start workflows for other Docker containers.'
    )
}

type OneMachineInput = { target?: unknown; targetDeviceId?: unknown }

export const namesOneMachine = ({ target, targetDeviceId }: OneMachineInput) =>
  Boolean(target) !== Boolean(targetDeviceId)
export const namesAtMostOneMachine = ({ target, targetDeviceId }: OneMachineInput) => !target || !targetDeviceId

/** What the reference adds to the scope of an operation that can name a machine other than a device. */
export const machineScopeNote =
  'With a virtual machine also `virtual-machines:use`, and with a container workspace `container-workspaces:use`.'

type DeviceOptions = {
  attachmentId?: string
  profileMode?: string
  profileName?: string
  useCurrentProfile?: boolean
  startPolicy?: string
}

/** Refuses what only a device has, when the request names another machine. */
export const assertNoDeviceOptions = (target: WorkflowTargetRef | undefined, options: DeviceOptions) => {
  if (target?.kind !== 'virtual-machine' && target?.kind !== 'container-workspace') return
  if (
    options.attachmentId ||
    options.profileMode ||
    options.profileName ||
    options.useCurrentProfile ||
    options.startPolicy === 'start-if-needed'
  ) {
    const machines = target.kind === 'virtual-machine' ? 'Virtual machines' : 'Container workspaces'
    throw new PublicActionError(`${machines} take no attachment, startup or profile options.`, {
      code: 'validation',
      status: 400
    })
  }
}

const namesMachine = z.object({
  target: z.discriminatedUnion('kind', [virtualMachineTargetSchema, containerWorkspaceTargetSchema])
})
const settingsNameMachine = z.object({ settings: namesMachine })

/** The virtual machine or container workspace that a request body names, also one that was refused. */
export const requestedMachine = (body: unknown) =>
  namesMachine.safeParse(body).data?.target ?? settingsNameMachine.safeParse(body).data?.settings.target
