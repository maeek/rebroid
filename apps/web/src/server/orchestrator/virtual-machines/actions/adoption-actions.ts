'use server'

import { accountIdSchema } from '@rebroid/core/contracts/accounts'
import { updateMachineMetadataSchema } from '@rebroid/core/virtual-machines/metadata'
import { z } from 'zod'
import { toActionError } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { routeResourceId } from '@/server/http/route-input'
import { assertVirtualMachineOwner } from '../assert-owner'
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

const access = () => authorizeVirtualMachines('admin')

/**
 * Gives an unowned machine an owner, then its display name, icon and color. The two orchestrator calls are not one
 * transaction: if the second fails, the machine stays owned under its libvirt name and the result says so.
 */
export const adoptVirtualMachineAction = serverAction({
  access,
  input: adoptInput,
  run: async ({ hostId, uuid, ownerUserId, ...details }, { caller }, requestId): Promise<AdoptVirtualMachineResult> => {
    await assertVirtualMachineOwner(ownerUserId)
    const owned = await client.setOwner(caller, hostId, uuid, ownerUserId)
    try {
      return { annotation: await client.updateMetadata(caller, hostId, uuid, details), details: 'saved' }
    } catch (error) {
      return {
        annotation: owned,
        details: 'failed',
        detailsError: toActionError(error, requestId, 'Could not save the name and icon.')
      }
    }
  },
  failure: 'Could not adopt the virtual machine.'
})

/** Transfers an owned machine to another account, or assigns one to an unowned machine. */
export const assignVirtualMachineOwnerAction = serverAction({
  access,
  input: ownerInput,
  run: async ({ hostId, uuid, ownerUserId }, { caller }) => {
    await assertVirtualMachineOwner(ownerUserId)
    return client.setOwner(caller, hostId, uuid, ownerUserId)
  },
  failure: 'Could not change the owner.'
})

/** Clears the owner. The machine's name, icon, tags and note stay; it leaves its owner's Machines. */
export const releaseVirtualMachineAction = serverAction({
  access,
  input: target,
  run: ({ hostId, uuid }, { caller }) => client.setOwner(caller, hostId, uuid, null),
  failure: 'Could not release the virtual machine.'
})
