'use client'

import { useMemo } from 'react'
import { remoteDesktopProtocols } from '@rebroid/core/contracts/remote-desktop-values'
import { useQuery } from '@tanstack/react-query'
import { ActionResultError } from '@/shared/actions/action-result'
import { machineConnectionsQuery } from '@/shared/ui/remote-desktop-form/machine-connections-query'

/** Remote desktops were turned off, or the account lost the machine: what the page read before is void. */
const isWithdrawn = (error: unknown) =>
  error instanceof ActionResultError && (error.failure.status === 403 || error.failure.status === 404)

/**
 * The connections that a machine's screen can switch to. A list that cannot be read never holds up the machine's own
 * console: there is nothing to switch to then.
 */
export const useMachineConnections = (hostId: string, uuid: string, enabled: boolean) => {
  const { data, error, isPending } = useQuery({ ...machineConnectionsQuery(hostId, uuid), enabled })
  const shown = enabled && !isWithdrawn(error) ? data?.connections : undefined
  const connections = useMemo(
    () => (shown ?? []).filter(({ protocol }) => remoteDesktopProtocols.includes(protocol)),
    [shown]
  )
  return { connections, isPending: enabled && isPending }
}
