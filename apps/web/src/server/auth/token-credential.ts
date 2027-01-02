import { createHash, randomBytes } from 'node:crypto'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { findActiveAccountSession } from '@/server/persistence/account-sessions-repository'
import { readUsersFileFromDatabase } from '@/server/persistence/users-repository'
import { hasPermission, type PermissionMap, type ResourceQuota } from '@/shared/permissions/permissions'
import { mfaSetupRequired } from './account-policy'
import { forbiddenError } from './permission-errors'
import { toPublicUser } from './user-model'
import type { AccountSessionIdentity } from './session-identity'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantMark } from '@rebroid/core/access/assistant-mark'

/** What API tokens and the tokens of AI assistants have in common. */

export const invalidCredential = () =>
  new PublicActionError('A valid API token is required.', {
    messageKey: 'errors.auth.apiTokenRequired',
    code: 'unauthenticated',
    status: 401
  })

export const operationForbidden = () =>
  forbiddenError('This account or token cannot perform the requested operation.', 'errors.auth.operationNotAllowed')

export const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex')

export const newCredential = (prefix: 'rba' | 'rbm') => `${prefix}_${randomBytes(32).toString('base64url')}`

/** The token of a request: `rba_` for an API token, `rbm_` for an assistant. */
export const credentialOf = (request: Request) =>
  /^Bearer (rb[am]_[A-Za-z0-9_-]{43})$/i.exec(request.headers.get('authorization') ?? '')?.[1]

export const currentTokenOwner = (ownerId: string) => {
  const snapshot = readUsersFileFromDatabase(ownerId)
  const account = snapshot?.users[0]
  if (!snapshot || !account || account.disabled || account.passwordChangeRequired) throw invalidCredential()
  const owner = toPublicUser(snapshot, account)
  if (mfaSetupRequired(owner))
    throw new PublicActionError('The account of this token has to set up multi-factor authentication first.', {
      code: 'forbidden',
      status: 403
    })
  if (!hasPermission(owner.effectivePermissions, 'api-tokens:manage')) throw operationForbidden()
  return owner
}

/** An account that acts through one of its tokens. That of an assistant names it, and its limits decide instead of scopes. */
export type ApiTokenActor = {
  tokenId: string
  scopes: ApiTokenScope[]
  assistant?: AssistantMark
  ownerUserId: string
  groupIds: readonly string[]
  isPlatformAdmin: boolean
  permissions: PermissionMap
  quotas: ResourceQuota
}

export const actorOfToken = (
  tokenId: string,
  scopes: ApiTokenScope[],
  owner: ReturnType<typeof currentTokenOwner>
): ApiTokenActor => ({
  tokenId,
  scopes,
  ownerUserId: owner.id,
  groupIds: owner.groupIds,
  isPlatformAdmin: owner.isPlatformAdmin,
  permissions: owner.effectivePermissions,
  quotas: owner.effectiveQuotas
})

export const assertSession = (identity: AccountSessionIdentity) => {
  const session = findActiveAccountSession(identity)
  if (!session || session.passwordChangeRequired) throw operationForbidden()
}

/** When a token made now ends. Refuses more days than the administrator allows. */
export const expiryOf = (createdAt: number, expiryDays: number) => {
  const maxExpiryDays = readAccountPolicy().apiTokenMaxExpiryDays
  if (expiryDays > maxExpiryDays)
    throw new PublicActionError(`Tokens can last at most ${maxExpiryDays} days.`, {
      messageKey: 'errors.apiTokens.expiryTooLong',
      messageValues: { days: maxExpiryDays },
      code: 'validation',
      status: 422
    })
  return createdAt + expiryDays * 86400_000
}
