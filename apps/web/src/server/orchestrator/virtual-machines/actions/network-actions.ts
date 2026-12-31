'use server'

import {
  createNetworkResponseSchema,
  createNetworkSchema,
  networkActionResponseSchema,
  networkConfigUpdateResponseSchema,
  setNetworkAutostartSchema,
  updateNetworkConfigSchema
} from '@rebroid/core/virtual-machines/networks'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { encodePathSegment } from '../../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../../request'
import { authorizeAdminChange, recordInventoryChange } from '../admin-change'
import { scoped } from '../caller'
import { hostPath } from '../paths'
import { readNetworkMachines } from '../reads'
import { byField, refusedAsFieldErrors } from '../refused-changes'
import type {
  VirtualMachineNetworkAction,
  VirtualMachineNetworkConfigChange,
  VirtualMachineNetworkConfigUpdate
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const attachedInput = target.pick({ hostId: true }).extend({ networkName: z.string().min(1).max(255) })
/** A change has either settings or XML. Each is parsed on its own: a union does not tell which field it refused. */
const settingsChange = updateNetworkConfigSchema.omit({ xml: true }).required()
const xmlChange = updateNetworkConfigSchema.omit({ settings: true }).required()

type NetworkTarget = z.infer<typeof target>

const ref = ({ hostId, uuid }: NetworkTarget) => ({ hostId, id: uuid })
const networkPath = ({ hostId, uuid }: NetworkTarget) => `${hostPath(hostId)}/networks/${encodePathSegment(uuid)}`

const networkAction = (action: VirtualMachineNetworkAction, failure: string) =>
  serverAction({
    access: authorizeAdminChange,
    input: target,
    run: async (network, account) => {
      const changed = await emptyRequest(`${networkPath(network)}/actions/${action}`, networkActionResponseSchema, {
        method: 'POST',
        ...scoped(account.caller)
      })
      recordInventoryChange(account, `network.${action}`, { ...ref(network), name: changed.network.name })
      return changed
    },
    failure
  })
const startNetwork = networkAction('start', 'Could not start the network.')
const stopNetwork = networkAction('stop', 'Could not stop the network.')
const restartNetwork = networkAction('restart', 'Could not restart the network.')

/** Starts inactive networks. Administrators only. */
export const startVirtualMachineNetworksAction = async (networks: NetworkTarget[]) => runBulk(networks, startNetwork)

/** Stops active networks; machines attached to them lose their connection. Administrators only. */
export const stopVirtualMachineNetworksAction = async (networks: NetworkTarget[]) => runBulk(networks, stopNetwork)

/** Stops and starts active networks, so they run their stored definition. Attached machines lose their connection briefly. */
export const restartVirtualMachineNetworksAction = async (networks: NetworkTarget[]) =>
  runBulk(networks, restartNetwork)

/**
 * Stores new settings or XML for a network, checked against the revision the editor read. A running network takes
 * lease, range, DNS host and port group changes at once and the rest when it restarts. Administrators only.
 */
export const updateVirtualMachineNetworkConfigAction = async (
  hostId: string,
  uuid: string,
  change: VirtualMachineNetworkConfigChange
) =>
  runSafeAction<VirtualMachineNetworkConfigUpdate>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, { hostId, uuid })
      const parsed = parseActionInput(change?.xml === undefined ? settingsChange : xmlChange, change)
      const updated = await refusedAsFieldErrors(
        () =>
          jsonRequest(
            `${networkPath(input)}/config`,
            'PUT',
            parsed,
            networkConfigUpdateResponseSchema,
            scoped(account.caller)
          ),
        'Some of the network settings were refused.',
        byField('settings')
      )
      recordInventoryChange(account, 'network.update', { ...ref(input), name: updated.config.name })
      return updated
    },
    { fallbackMessage: 'Could not save the network settings.' }
  )

export const setVirtualMachineNetworkAutostartAction = serverAction({
  access: authorizeAdminChange,
  input: target.extend(setNetworkAutostartSchema.shape),
  run: async ({ enabled, ...network }, account) => {
    const changed = await jsonRequest(
      `${networkPath(network)}/autostart`,
      'PUT',
      { enabled },
      networkActionResponseSchema,
      scoped(account.caller)
    )
    recordInventoryChange(account, 'network.autostart', { ...ref(network), name: changed.network.name }, { enabled })
    return changed
  },
  failure: 'Could not change autostart.'
})

/** Defines a NAT or isolated network and optionally autostarts and starts it. Administrators only. */
export const createVirtualMachineNetworkAction = serverAction({
  access: authorizeAdminChange,
  input: createNetworkSchema.extend({ hostId: routeResourceId }),
  run: async ({ hostId, ...network }, account) => {
    const created = await jsonRequest(
      `${hostPath(hostId)}/networks`,
      'POST',
      network,
      createNetworkResponseSchema,
      scoped(account.caller)
    )
    recordInventoryChange(account, 'network.create', { ...ref(created.network), name: created.network.name })
    return created
  },
  failure: 'Could not create the network. Check that its name is not already in use.'
})

const removeNetwork = serverAction({
  access: authorizeAdminChange,
  input: target,
  run: async (network, account) => {
    await requestVoid(networkPath(network), { method: 'DELETE', ...scoped(account.caller) })
    recordInventoryChange(account, 'network.delete', ref(network))
  },
  failure: 'Could not delete the network. Stop it first.'
})

/** Removes the definitions of stopped networks. Administrators only. */
export const removeVirtualMachineNetworksAction = async (networks: NetworkTarget[]) => runBulk(networks, removeNetwork)

const readAttachedMachines = (network: z.infer<typeof attachedInput>) =>
  runSafeAction<string[]>(
    async () => {
      const input = parseActionInput(attachedInput, network)
      const machines = await readNetworkMachines(input.hostId, input.networkName)
      return machines.map(machine => machine.displayName ?? machine.name)
    },
    { fallbackMessage: 'Could not check the machines attached to the network.' }
  )

/** The names of the machines with an interface on each network, for the warning before the networks are deleted. */
export const readNetworksAttachedMachinesAction = async (networks: { hostId: string; networkName: string }[]) =>
  runBulk(networks, readAttachedMachines)
