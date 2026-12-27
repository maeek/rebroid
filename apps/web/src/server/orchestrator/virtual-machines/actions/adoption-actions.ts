'use server'

import { accountIdSchema } from '@rebroid/core/contracts/accounts'
import { updateMachineMetadataSchema } from '@rebroid/core/virtual-machines/metadata'
import { z } from 'zod'
import { runSafeAction, toActionError } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { routeResourceId } from '@/server/http/route-input'
import { canOwnVirtualMachines } from '@/server/users/virtual-machine-owners'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type { ActionError } from '@/shared/actions/action-result'
import type { VirtualMachineAnnotation } from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const ownerInput = target.extend({ ownerUserId: accountIdSchema })
const adoptInput = ownerInput.extend({
  ...updateMachineMetadataSchema.pick({ displayName: true, icon: true }).required().shape,
  ...updateMachineMetadataSchema.pick({ color: true }).shape
})

/** What adopting did. The owner is set whenever the action succeeds; the name, icon and color are a second request. */
export type AdoptVirtualMachineResult = {
  annotation: VirtualMachineAnnotation
  /** `failed` means the machine is owned under its libvirt name and `detailsError` says why. */
  details: 'saved' | 'failed'
  detailsError?: ActionError
}

/** An owner has to be an enabled account that can see virtual machines, or an administrator. */
const assertEligibleOwner = async (ownerUserId: string) => {
  if (await canOwnVirtualMachines(ownerUserId)) return
  throw new PublicActionError('This account cannot own virtual machines.', {
    code: 'validation',
    status: 422,
    fieldErrors: { ownerUserId: ['This account cannot own virtual machines.'] },
    messageKey: 'errors.accounts.vmOwnerNotEligible'
  })
}

/**
 * Gives an unowned machine an owner, then its display name, icon and color. The two orchestrator calls are not one
 * transaction: if the second fails, the machine stays owned under its libvirt name and the result says so.
 */
export const adoptVirtualMachineAction = async (
  hostId: string,
  uuid: string,
  details: { ownerUserId: string } & Pick<VirtualMachineAnnotation, 'displayName' | 'icon' | 'color'>
) =>
  runSafeAction<AdoptVirtualMachineResult>(
    async requestId => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(adoptInput, { hostId, uuid, ...details })
      await assertEligibleOwner(input.ownerUserId)
      const owned = await client.setOwner(caller, input.hostId, input.uuid, input.ownerUserId)
      try {
        const annotation = await client.updateMetadata(caller, input.hostId, input.uuid, {
          displayName: input.displayName,
          icon: input.icon,
          color: input.color
        })
        return { annotation, details: 'saved' as const }
      } catch (error) {
        return {
          annotation: owned,
          details: 'failed' as const,
          detailsError: toActionError(error, requestId, 'Could not save the name and icon.')
        }
      }
    },
    { fallbackMessage: 'Could not adopt the virtual machine.' }
  )

/** Transfers an owned machine to another account, or assigns one to an unowned machine. */
export const assignVirtualMachineOwnerAction = async (hostId: string, uuid: string, ownerUserId: string) =>
  runSafeAction<VirtualMachineAnnotation>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(ownerInput, { hostId, uuid, ownerUserId })
      await assertEligibleOwner(input.ownerUserId)
      return client.setOwner(caller, input.hostId, input.uuid, input.ownerUserId)
    },
    { fallbackMessage: 'Could not change the owner.' }
  )

/** Clears the owner. The machine's name, icon, tags and note stay; it leaves its owner's Machines. */
export const releaseVirtualMachineAction = async (hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineAnnotation>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, uuid })
      return client.setOwner(caller, input.hostId, input.uuid, null)
    },
    { fallbackMessage: 'Could not release the virtual machine.' }
  )
