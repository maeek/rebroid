import { virtualMachineTargetSchema, workflowTargetSchema } from '@rebroid/core/automation/targets'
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
    .describe('A device or a virtual machine. The API does not start workflows for Docker containers.')
}

type OneMachineInput = { target?: unknown; targetDeviceId?: unknown }

export const namesOneMachine = ({ target, targetDeviceId }: OneMachineInput) =>
  Boolean(target) !== Boolean(targetDeviceId)
export const namesAtMostOneMachine = ({ target, targetDeviceId }: OneMachineInput) => !target || !targetDeviceId

/** What the reference adds to the scope of an operation that can name a virtual machine. */
export const virtualMachineScopeNote = 'With a virtual machine also `virtual-machines:use`.'

type DeviceOptions = {
  attachmentId?: string
  profileMode?: string
  profileName?: string
  useCurrentProfile?: boolean
  startPolicy?: string
}

/** Refuses what only a device has, when the request names another machine. */
export const assertNoDeviceOptions = (target: WorkflowTargetRef | undefined, options: DeviceOptions) => {
  if (target?.kind !== 'virtual-machine') return
  if (
    options.attachmentId ||
    options.profileMode ||
    options.profileName ||
    options.useCurrentProfile ||
    options.startPolicy === 'start-if-needed'
  ) {
    throw new PublicActionError('Virtual machines take no attachment, startup or profile options.', {
      code: 'validation',
      status: 400
    })
  }
}

const namesVirtualMachine = z.object({ target: virtualMachineTargetSchema })
const settingsNameVirtualMachine = z.object({ settings: namesVirtualMachine })

/** The virtual machine that a request body names, also one that was refused. */
export const requestedVirtualMachine = (body: unknown) =>
  namesVirtualMachine.safeParse(body).data?.target ?? settingsNameVirtualMachine.safeParse(body).data?.settings.target
