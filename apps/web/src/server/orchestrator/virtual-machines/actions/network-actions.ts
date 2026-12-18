'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import type {
  VirtualMachineNetworkAction,
  VirtualMachineNetworkActionResponse
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const autostartInput = target.extend({ enabled: z.boolean() })

const failures = {
  start: 'Could not start the network.',
  stop: 'Could not stop the network.'
} as const satisfies Record<VirtualMachineNetworkAction, string>

const runNetworkAction = (action: VirtualMachineNetworkAction, hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, uuid })
      return client.runNetworkAction(caller, input.hostId, input.uuid, action)
    },
    { fallbackMessage: failures[action] }
  )

/** Starts an inactive network. Administrators only. */
export const startVirtualMachineNetworkAction = async (hostId: string, uuid: string) =>
  runNetworkAction('start', hostId, uuid)

/** Stops an active network; machines attached to it lose their connection. Administrators only. */
export const stopVirtualMachineNetworkAction = async (hostId: string, uuid: string) =>
  runNetworkAction('stop', hostId, uuid)

export const setVirtualMachineNetworkAutostartAction = async (hostId: string, uuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(autostartInput, { hostId, uuid, enabled })
      return client.setNetworkAutostart(caller, input.hostId, input.uuid, input.enabled)
    },
    { fallbackMessage: 'Could not change autostart.' }
  )
