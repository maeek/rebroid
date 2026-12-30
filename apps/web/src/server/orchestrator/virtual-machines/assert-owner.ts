import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { canOwnVirtualMachines } from '@/server/users/virtual-machine-owners'

/** An owner has to be an enabled account that can see virtual machines, or an administrator. */
export const assertVirtualMachineOwner = async (ownerUserId: string) => {
  if (await canOwnVirtualMachines(ownerUserId)) return
  throw new PublicActionError('This account cannot own virtual machines.', {
    code: 'validation',
    status: 422,
    fieldErrors: { ownerUserId: ['This account cannot own virtual machines.'] },
    messageKey: 'errors.accounts.vmOwnerNotEligible'
  })
}
