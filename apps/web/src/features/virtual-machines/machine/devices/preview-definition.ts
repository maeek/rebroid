import { actionError, isActionResult, type ActionResult } from '@/shared/actions/action-result'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import type { VirtualMachineDefinition, VirtualMachineDefinitionChange } from '@/shared/contracts/virtual-machines'

export type DefinitionPreview = { xml: string; definition: VirtualMachineDefinition }

/**
 * The domain XML a change would produce, without saving it. A plain request, not a Server Action: the router holds
 * every navigation behind a running Server Action, and the host can take a while to answer.
 */
export const previewDefinition = async (
  hostId: string,
  uuid: string,
  change: VirtualMachineDefinitionChange,
  signal?: AbortSignal
): Promise<ActionResult<DefinitionPreview>> => {
  const response = await fetch(`${virtualMachineRoute(hostId, uuid)}/definition/preview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(change),
    signal
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error
    return null
  })
  const payload: unknown = await response?.json().catch(() => null)
  if (isActionResult<DefinitionPreview>(payload)) return payload
  return actionError({ message: 'Could not prepare the domain XML.', retryable: true })
}
