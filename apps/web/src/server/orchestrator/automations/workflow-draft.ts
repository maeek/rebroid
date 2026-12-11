import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { orchestratorAutomationsClient } from './client'
import type { DraftAutomationYamlInput } from '@/shared/contracts/automation'

// Route handlers and Server Actions can load separate copies of this module, so the slots live on globalThis.
const runtime = globalThis as typeof globalThis & { rebroidActiveDraftOwners?: Set<string> }
const activeDraftOwners = (runtime.rebroidActiveDraftOwners ??= new Set<string>())
const draftLimit = 10
const draftWindowMs = 15 * 60 * 1000

export const openWorkflowDraft = async (ownerUserId: string, input: DraftAutomationYamlInput, signal?: AbortSignal) => {
  if (activeDraftOwners.has(ownerUserId)) {
    throw new PublicActionError('A workflow draft is already running.', { code: 'rate_limited', status: 429 })
  }
  if (!consumeRateLimit(`workflow-draft:${ownerUserId}`, draftLimit, draftWindowMs)) {
    throw new PublicActionError('Too many workflow drafts. Try again later.', { code: 'rate_limited', status: 429 })
  }

  activeDraftOwners.add(ownerUserId)
  try {
    const response = await orchestratorAutomationsClient.draftYamlStream(input, signal)
    if (!response.body) {
      throw new PublicActionError('Draft stream did not return a response body.', {
        code: 'upstream_error',
        status: 502
      })
    }
    const reader = response.body.getReader()
    let released = false
    const release = () => {
      if (released) return
      released = true
      reader.releaseLock()
      activeDraftOwners.delete(ownerUserId)
    }
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await reader.read()
          if (next.done) {
            controller.close()
            release()
          } else {
            controller.enqueue(next.value)
          }
        } catch (error) {
          release()
          controller.error(error)
        }
      },
      async cancel(reason: unknown) {
        try {
          await reader.cancel(reason)
        } finally {
          release()
        }
      }
    })
  } catch (error) {
    activeDraftOwners.delete(ownerUserId)
    throw error
  }
}
