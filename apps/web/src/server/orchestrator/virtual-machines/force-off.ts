import 'server-only'
import { z } from 'zod'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'

export const forceOffMachine = async (hostIdParam: string, uuidParam: string) => {
  const { caller, maxOpenMachines } = await authorizeVirtualMachines('stop')
  const hostId = parseRouteInput(routeResourceId, hostIdParam, 'Invalid host.')
  const uuid = parseRouteInput(z.uuid(), uuidParam, 'Invalid machine.')
  return client.runAction(caller, hostId, uuid, 'force-off', maxOpenMachines)
}
