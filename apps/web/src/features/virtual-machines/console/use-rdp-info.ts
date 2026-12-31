import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { getBff, sendBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { ChooseRdpSignIn, MachineRdpInfo, RdpSignIn } from '@rebroid/core/virtual-machines/console'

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

/**
 * Uses one of the account's saved sign-ins for RDP of a machine from now on, or none. `address` is the entered one that
 * the person saw: the sign-in is for no other.
 */
export const chooseRdpSignIn = async (
  queryClient: QueryClient,
  { hostId, uuid }: { hostId: string; uuid: string },
  address: string | null,
  signInId: string | null
) => {
  const choice: ChooseRdpSignIn = { address, signInId }
  const chosen = await sendBff<RdpSignIn>(`${rdpRoute(hostId, uuid)}/sign-in`, choice, 'PATCH')
  queryClient.setQueryData(
    rdpInfoQuery(hostId, uuid).queryKey,
    known => known && { ...known, signInId: chosen.signInId }
  )
}
