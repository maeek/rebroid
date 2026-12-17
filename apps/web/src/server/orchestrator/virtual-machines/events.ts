import 'server-only'
import { browserStreamUrl } from '@/server/orchestrator/browser-stream-url'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
import type { VirtualMachineEventStream } from '@/shared/contracts/virtual-machines'

/** Mints the token for the live stream, scoped like the machine list, and returns the URL the browser opens. */
export const createVirtualMachineEventStream = async (signal: AbortSignal): Promise<VirtualMachineEventStream> => {
  const { caller } = await authorizeVirtualMachines('view')
  const { token, expiresAt } = await client.createEventStreamToken(caller, signal)
  const streamUrl = await browserStreamUrl('/virtual-machines/events/ws', new URLSearchParams({ token }))
  return { streamUrl, expiresAt }
}
