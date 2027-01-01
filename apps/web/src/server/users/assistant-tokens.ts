import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { toPublicUser } from '@/server/auth/user-model'
import { readUsersFile } from '@/server/auth/user-store'
import { listApiTokensWithScope } from '@/server/persistence/api-tokens-repository'
import { hasPermission } from '@/shared/permissions/permissions'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

/**
 * The tokens of assistants, of every account, for the administrator who decides what they can do. It takes the
 * administrator at the browser alone: no token reads what other tokens can do.
 */
export const readAssistantTokens = async (): Promise<AssistantToken[]> => {
  await requireAdmin()
  const directory = await readUsersFile()
  const accounts = new Map(directory.users.map(user => [user.id, user]))
  return listApiTokensWithScope('machines:control').flatMap(({ ownerId, token: { id, name, scopes, expiresAt } }) => {
    const account = accounts.get(ownerId)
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
