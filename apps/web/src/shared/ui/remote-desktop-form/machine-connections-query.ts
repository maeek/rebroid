import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { getBff, sendBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { CreateRemoteDesktopInput } from '@/shared/contracts/remote-desktops'
import type {
  MachineConnection,
  MachineConnections,
  SaveMachineConnection
} from '@rebroid/core/virtual-machines/connections'

type Machine = { hostId: string; uuid: string }

const connectionsRoute = (hostId: string, uuid: string) => `${virtualMachineRoute(hostId, uuid)}/connections`

export const connectionRoute = ({ hostId, uuid }: Machine, id: string) =>
  `${connectionsRoute(hostId, uuid)}/${encodeURIComponent(id)}`

/** The connections linked to a machine. A host's agent is asked what it can do, so the answer can take seconds. */
export const machineConnectionsQuery = (hostId: string, uuid: string) =>
  queryOptions({
    queryKey: ['virtual-machines', 'connections', hostId, uuid],
    queryFn: ({ signal }) => getBff<MachineConnections>(connectionsRoute(hostId, uuid), signal),
    staleTime: 30_000,
    retry: false
  })

/** Links a connection to a machine, or changes the one with `id`. Without a host it uses the address that is found. */
export const saveMachineConnection = async (
  queryClient: QueryClient,
  machine: Machine,
  { name, protocol, host, port, username, options, signInId }: CreateRemoteDesktopInput,
  id?: string
) => {
  const draft: SaveMachineConnection = { name, protocol, host: host || null, port, username, options, signInId }
  const { hostId, uuid } = machine
  const saved = id
    ? await sendBff<MachineConnection>(connectionRoute(machine, id), draft, 'PATCH')
    : await sendBff<MachineConnection>(connectionsRoute(hostId, uuid), draft)
  await queryClient.invalidateQueries({ queryKey: machineConnectionsQuery(hostId, uuid).queryKey })
  return saved
}
