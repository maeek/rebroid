import 'server-only'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { toPublicUser } from '@/server/auth/user-model'
import { readUsersFile } from '@/server/auth/user-store'
import { listApiTokensWithScope } from '@/server/persistence/api-tokens-repository'
import { hasPermission } from '@/shared/permissions/permissions'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

/** The tokens of assistants that belong to the accounts asked for, with what their owner can do now. */
const tokensOf = async (isAskedFor: (ownerId: string) => boolean): Promise<AssistantToken[]> => {
  const directory = await readUsersFile()
  const accounts = new Map(directory.users.map(user => [user.id, user]))
  return listApiTokensWithScope('machines:control').flatMap(({ ownerId, token: { id, name, scopes, expiresAt } }) => {
    const account = isAskedFor(ownerId) ? accounts.get(ownerId) : undefined
    if (!account) return []
    const { username, isPlatformAdmin, effectivePermissions, ...owner } = toPublicUser(directory, account)
    return [
      {
        id,
        name,
        scopes,
        expiresAt,
        owner: {
          name: owner.name || username,
          isPlatformAdmin,
          permissions: effectivePermissions,
          // As `currentTokenOwner` decides when a token is used.
          usesTokens:
            !owner.disabled && !owner.passwordChangeRequired && hasPermission(effectivePermissions, 'api-tokens:manage')
        }
      }
    ]
  })
}

/**
 * The tokens of every account, for the administrator who decides what assistants can do. It takes the administrator at
 * the browser alone: no token reads what other tokens can do.
 */
export const readAssistantTokens = async () => {
  await requireAdmin()
  return tokensOf(() => true)
}

/** The tokens of the person at the browser, who limits their own assistants. */
export const readOwnAssistantTokens = async () => {
  const user = await getCurrentUser()
  return tokensOf(ownerId => ownerId === user.id)
}
