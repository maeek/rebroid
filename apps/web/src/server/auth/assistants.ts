import { randomUUID } from 'node:crypto'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  insertAssistant,
  readAssistantCredential,
  renewAssistantToken
} from '@/server/persistence/assistants-repository'
import { apiTokenExpiryDays, personalTokenScopeOptions, type ApiTokenScope } from '@/shared/contracts/api-token'
import { assistantTools, type AssistantSummary, type ConnectAssistantInput } from '@/shared/contracts/assistant'
import { shellRules } from '@/shared/model/settings/access-rules'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import {
  actorOfToken,
  assertSession,
  credentialOf,
  currentTokenOwner,
  expiryOf,
  newCredential,
  operationForbidden,
  tokenDigest,
  type ApiTokenActor
} from './token-credential'
import type { AccountSessionIdentity } from './session-identity'

/**
 * The AI assistants that people connect. The token of one opens the MCP server and nothing else, and has no scopes: what
 * the assistant may do is set for it, within what the administrator allows.
 */

export const assistantNameField = z.string().trim().min(1).max(100)
const expiryField = z.number().refine(days => apiTokenExpiryDays.some(value => value === days))

const connectSchema = z.strictObject({
  name: assistantNameField,
  tool: z.enum(assistantTools),
  access: z
    .strictObject({
      assistantRules: z.record(z.enum(assistantRuleIds), z.boolean()),
      shell: z.enum(shellRules)
    })
    .nullable(),
  expiryDays: expiryField
})

const invalidInput = () =>
  new PublicActionError('Choose a name, what the assistant can do, and how long the token lasts.', {
    messageKey: 'errors.assistants.invalidInput',
    code: 'validation',
    status: 422
  })

export const connectAssistant = (identity: AccountSessionIdentity, input: ConnectAssistantInput) => {
  const parsed = connectSchema.safeParse(input)
  if (!parsed.success) throw invalidInput()
  const { expiryDays, ...fields } = parsed.data
  const createdAt = Date.now()
  const assistant: AssistantSummary = {
    ...fields,
    id: randomUUID(),
    createdAt,
    expiresAt: expiryOf(createdAt, expiryDays),
    lastUsedAt: null
  }
  const credential = newCredential('rbm')
  insertAssistant(identity.userId, tokenDigest(credential), assistant, () => {
    assertSession(identity)
    currentTokenOwner(identity.userId)
  })
  return { assistant, credential }
}

/** Ends the token of an assistant and gives it another one. What it may do stays. */
export const renewAssistant = (identity: AccountSessionIdentity, id: string, expiryDays: number) => {
  if (!expiryField.safeParse(expiryDays).success) throw invalidInput()
  const credential = newCredential('rbm')
  const token = { digest: tokenDigest(credential), expiresAt: expiryOf(Date.now(), expiryDays) }
  const assistant = renewAssistantToken(identity.userId, id, token, () => {
    assertSession(identity)
    currentTokenOwner(identity.userId)
  })
  return assistant && { assistant, credential }
}

/** The assistant as an account that acts. It has every scope that its owner can give, because its limits decide. */
export const authorizeAssistant = (lookup: Parameters<typeof readAssistantCredential>[0], ...anyOf: ApiTokenScope[]) =>
  readAssistantCredential(lookup, ({ id }, ownerId): ApiTokenActor => {
    const owner = currentTokenOwner(ownerId)
    const scopes = personalTokenScopeOptions(owner.isPlatformAdmin)
    if (anyOf.length > 0 && !anyOf.some(scope => scopes.includes(scope))) throw operationForbidden()
    return { ...actorOfToken(id, scopes, owner), assistant: id }
  })

/** Lets an assistant into the MCP server by its token. */
export const authenticateAssistant = (request: Request) => {
  const credential = credentialOf(request)
  const actor = credential && authorizeAssistant({ digest: tokenDigest(credential) })
  if (actor) return actor
  throw new PublicActionError(
    'This needs the token of an AI assistant. Connect one in the console under Automations → MCP.',
    { code: 'unauthenticated', status: 401 }
  )
}
