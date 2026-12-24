import { queryOptions } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from './use-console-info'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

export const rdpRoute = (hostId: string, uuid: string) => `${virtualMachineRoute(hostId, uuid)}/console/rdp`

/** How often a guest that Remote Desktop cannot open yet is looked at again. */
export const rdpInfoPollMs = 10_000

/** Whether Remote Desktop of a machine's guest can open: its addresses and its certificate. */
export const rdpInfoQuery = (hostId: string, uuid: string) =>
  queryOptions({
    queryKey: ['virtual-machines', 'rdp-info', hostId, uuid],
    queryFn: ({ signal }) => getBff<MachineRdpInfo>(rdpRoute(hostId, uuid), signal),
    staleTime: 0
  })
