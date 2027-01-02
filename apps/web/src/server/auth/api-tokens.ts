import { randomUUID } from 'node:crypto'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  deletePersonalApiToken,
  insertPersonalApiToken,
  readPersonalTokenAccess
} from '@/server/persistence/api-tokens-repository'
import { isAssistantDigest } from '@/server/persistence/assistants-repository'
import {
  apiTokenExpiryDays,
  apiTokenScopes,
  mcpPath,
  personalTokenScopeOptions,
  type ApiTokenScope,
  type ApiTokenSummary,
  type CreateApiTokenInput
} from '@/shared/contracts/api-token'
import { authorizeAssistant } from './assistants'
import {
  actorOfToken,
  assertSession,
  credentialOf,
  currentTokenOwner,
  expiryOf,
  invalidCredential,
  newCredential,
  operationForbidden,
  tokenDigest,
  type ApiTokenActor
} from './token-credential'
import type { AccountSessionIdentity } from './session-identity'

export type { ApiTokenActor } from './token-credential'

const createTokenSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(z.enum(apiTokenScopes)).min(1).max(apiTokenScopes.length),
  expiryDays: z.number().refine(days => apiTokenExpiryDays.some(value => value === days))
})

export const issueApiToken = (identity: AccountSessionIdentity, input: CreateApiTokenInput) => {
  const parsed = createTokenSchema.safeParse(input)
  if (!parsed.success)
    throw new PublicActionError('Choose a token name, scopes, and expiration.', {
      messageKey: 'errors.apiTokens.invalidInput',
      code: 'validation',
      status: 422
    })
  const { name, scopes, expiryDays } = parsed.data
  const createdAt = Date.now()
  const expiresAt = expiryOf(createdAt, expiryDays)
  const credential = newCredential('rba')
  const token: ApiTokenSummary = {
    id: randomUUID(),
    name,
    scopes: [...new Set(scopes)],
    createdAt,
    expiresAt,
    lastUsedAt: null
  }
  insertPersonalApiToken(identity.userId, tokenDigest(credential), token, () => {
    assertSession(identity)
    const owner = currentTokenOwner(identity.userId)
    const allowed = personalTokenScopeOptions(owner.isPlatformAdmin)
    if (!token.scopes.every(scope => allowed.includes(scope))) throw operationForbidden()
  })
  return { token, credential }
}

export const revokeApiToken = (identity: AccountSessionIdentity, tokenId: string) => {
  if (!z.uuid().safeParse(tokenId).success)
    throw new PublicActionError('Invalid token ID.', {
      messageKey: 'errors.apiTokens.invalidId',
      code: 'validation',
      status: 422
    })
  return deletePersonalApiToken(identity.userId, tokenId, () => assertSession(identity))
}

/** The token has to have one of the scopes, and its owner may still give it. */
const authorize = (lookup: Parameters<typeof readPersonalTokenAccess>[0], ...anyOf: ApiTokenScope[]) =>
  readPersonalTokenAccess(lookup, (token, ownerId): ApiTokenActor => {
    const owner = currentTokenOwner(ownerId)
    const allowed = personalTokenScopeOptions(owner.isPlatformAdmin)
    if (!anyOf.some(scope => token.scopes.includes(scope) && allowed.includes(scope))) throw operationForbidden()
    return actorOfToken(token.id, token.scopes, owner)
  })

export const authenticateApiToken = (request: Request, scope: ApiTokenScope) => {
  const credential = credentialOf(request)
  if (!credential) throw invalidCredential()
  const digest = tokenDigest(credential)
  const actor = authorize({ digest }, scope)
  if (actor) return actor
  if (isAssistantDigest(digest))
    throw new PublicActionError(
      `This is the token of an AI assistant, which works only at ${mcpPath}. Generate an API token for scripts under Account → Security.`,
      { code: 'forbidden', status: 403 }
    )
  throw invalidCredential()
}

/** The token or the assistant behind something that goes on, such as a run: what was taken from it since counts at once. */
export const reauthorizeApiToken = (ownerUserId: string, tokenId: string, ...anyOf: ApiTokenScope[]) => {
  const lookup = { id: tokenId, ownerId: ownerUserId }
  const actor = authorize(lookup, ...anyOf) ?? authorizeAssistant(lookup, ...anyOf)
  if (!actor) throw invalidCredential()
  return actor
}
