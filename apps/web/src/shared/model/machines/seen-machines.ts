import { forgetSeen } from '@/shared/model/seen-pages'
import type { QueryClient } from '@tanstack/react-query'

/** The name under which the Machines page keeps what it showed last. See `useSeen`. */
export const seenMachinesName = 'machines'

/** After a machine was deleted on its own page, so that the list does not show it once more. */
export const forgetSeenMachines = (client: QueryClient) => forgetSeen(client, seenMachinesName)
