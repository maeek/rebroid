import { createHash, randomBytes, randomUUID } from 'node:crypto'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { findActiveAccountSession } from '@/server/persistence/account-sessions-repository'
import {
  deletePersonalApiToken,
  insertPersonalApiToken,
  readPersonalTokenAccess
} from '@/server/persistence/api-tokens-repository'
import { readUsersFileFromDatabase } from '@/server/persistence/users-repository'
import {
  apiTokenExpiryDays,
  apiTokenScopes,
  personalTokenScopeOptions,
  type ApiTokenScope,
  type ApiTokenSummary,
  type CreateApiTokenInput
} from '@/shared/contracts/api-token'
import { hasPermission } from '@/shared/permissions/permissions'
import { forbiddenError } from './permission-errors'
import { toPublicUser } from './user-model'
import type { AccountSessionIdentity } from './session-identity'

const invalidCredential = () =>
  new PublicActionError('A valid API token is required.', {
    messageKey: 'errors.auth.apiTokenRequired',
    code: 'unauthenticated',
    status: 401
  })
const forbidden = () =>
  forbiddenError('This account or token cannot perform the requested operation.', 'errors.auth.operationNotAllowed')
const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex')

const currentTokenOwner = (ownerId: string) => {
  const snapshot = readUsersFileFromDatabase(ownerId)
  const account = snapshot?.users[0]
  if (!snapshot || !account || account.disabled || account.passwordChangeRequired) throw invalidCredential()
  const owner = toPublicUser(snapshot, account)
  if (!hasPermission(owner.effectivePermissions, 'api-tokens:manage')) throw forbidden()
  return owner
}

const assertSession = (identity: AccountSessionIdentity) => {
  const session = findActiveAccountSession(identity)
  if (!session || session.passwordChangeRequired) throw forbidden()
}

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
  const maxExpiryDays = readAccountPolicy().apiTokenMaxExpiryDays
  if (expiryDays > maxExpiryDays) {
    throw new PublicActionError(`Tokens can last at most ${maxExpiryDays} days.`, {
      messageKey: 'errors.apiTokens.expiryTooLong',
      messageValues: { days: maxExpiryDays },
      code: 'validation',
      status: 422
    })
  }
  const createdAt = Date.now()
  const credential = 'rba_' + randomBytes(32).toString('base64url')
  const token: ApiTokenSummary = {
    id: randomUUID(),
    name,
    scopes: [...new Set(scopes)],
    createdAt,
    expiresAt: createdAt + expiryDays * 86400_000,
    lastUsedAt: null
  }
  insertPersonalApiToken(identity.userId, tokenDigest(credential), token, () => {
    assertSession(identity)
    const owner = currentTokenOwner(identity.userId)
    const allowed = personalTokenScopeOptions(owner.isPlatformAdmin)
    if (!token.scopes.every(scope => allowed.includes(scope))) throw forbidden()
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
const authorize = (lookup: Parameters<typeof readPersonalTokenAccess>[0], ...anyOf: ApiTokenScope[]) => {
  const principal = readPersonalTokenAccess(lookup, (token, ownerId) => {
    const owner = currentTokenOwner(ownerId)
    const allowed = personalTokenScopeOptions(owner.isPlatformAdmin)
    if (!anyOf.some(scope => token.scopes.includes(scope) && allowed.includes(scope))) throw forbidden()
    return {
      tokenId: token.id,
      scopes: token.scopes,
      ownerUserId: owner.id,
      isPlatformAdmin: owner.isPlatformAdmin,
      permissions: owner.effectivePermissions,
      quotas: owner.effectiveQuotas
    }
  })
  if (!principal) throw invalidCredential()
  return principal
}

export const authenticateApiToken = (request: Request, scope: ApiTokenScope) => {
  const token = /^Bearer (rba_[A-Za-z0-9_-]{43})$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) throw invalidCredential()
  return authorize({ digest: tokenDigest(token) }, scope)
}

/** An account that acts through one of its tokens. */
export type ApiTokenActor = ReturnType<typeof authenticateApiToken>

export const reauthorizeApiToken = (ownerUserId: string, tokenId: string, ...anyOf: ApiTokenScope[]) =>
  authorize({ id: tokenId, ownerId: ownerUserId }, ...anyOf)
