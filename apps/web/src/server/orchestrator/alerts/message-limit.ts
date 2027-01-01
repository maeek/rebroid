import { messageLimits } from '@rebroid/core/contracts/alert-values'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { OperationActor } from '@/server/auth/operation-actor'

const windowMs = messageLimits.minutes * 60_000

type Sent = { source: string; at: number }

// Route handlers and Server Actions can load separate copies of this module, so the messages live on globalThis.
const runtime = globalThis as typeof globalThis & { rebroidSentMessages?: Map<string, Sent[]> }
const sent: Map<string, Sent[]> = (runtime.rebroidSentMessages ??= new Map<string, Sent[]>())

const isRecent = ({ at }: Sent) => at > Date.now() - windowMs

/** One step of a workflow in all its runs, or one token. */
const sourceOf = (actor: OperationActor | undefined) => {
  if (actor?.workflow) return { id: `${actor.workflow.workflowId}/${actor.workflow.stepId}`, name: 'This step' }
  if (actor?.tokenId) return { id: actor.tokenId, name: 'This token' }
  return { id: '', name: 'Your account' }
}

/**
 * Counts a message before it is sent, or refuses it. The part that one step or token gets is smaller than that of the
 * account, so that a loop which sends without end leaves room for the word that other workflows failed.
 */
export const countMessage = (ownerUserId: string, destinationId: string, actor: OperationActor | undefined) => {
  if (sent.size > 1_000) for (const [key, list] of sent) if (!list.some(isRecent)) sent.delete(key)
  const key = `${ownerUserId}/${destinationId}`
  const source = sourceOf(actor)
  const ofAccount = (sent.get(key) ?? []).filter(isRecent)
  const ofSource = ofAccount.filter(message => message.source === source.id)
  const refuseFrom = (name: string, messages: Sent[], most: number) => {
    if (messages.length < most) return
    const minutes = Math.ceil((messages[messages.length - most].at + windowMs - Date.now()) / 60_000)
    throw new PublicActionError(
      `${name} sent ${most} messages to this destination within ${messageLimits.minutes} minutes, which is the limit. The next one can be sent in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`,
      { code: 'rate_limited', status: 429 }
    )
  }
  refuseFrom(source.name, ofSource, messageLimits.perSource)
  refuseFrom('Your account', ofAccount, messageLimits.perAccount)
  sent.set(key, [...ofAccount, { source: source.id, at: Date.now() }])
}
