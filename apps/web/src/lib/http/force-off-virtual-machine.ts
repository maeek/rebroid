import { actionError, actionOk, ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import { sendBff } from './bff'
import type { VirtualMachineActionResponse } from '@/shared/contracts/virtual-machines'

/** Forces a machine off without waiting for a Server Action that is still running. */
export const forceOffVirtualMachine = async (
  hostId: string,
  uuid: string
): Promise<ActionResult<VirtualMachineActionResponse>> => {
  try {
    return actionOk(
      await sendBff<VirtualMachineActionResponse>(
        `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/force-off`,
        {}
      )
    )
  } catch (error) {
    return actionError(
      error instanceof ActionResultError ? error.failure : { message: 'Could not force off the virtual machine.' }
    )
  }
}
