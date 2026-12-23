import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import 'server-only'
import { z } from 'zod'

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
