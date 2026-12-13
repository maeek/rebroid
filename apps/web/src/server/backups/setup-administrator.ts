import 'server-only'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { readUsersFile } from '@/server/auth/user-store'
import type { BackupActor } from './backup-audit'

export type SetupAdministrator = BackupActor & { isPlatformAdmin: boolean }

/**
 * The initial administrator during setup: a signed-in administrator who is web's only account. The setup
 * screen runs before the required password change, so this reads the authenticated account, not the
 * current console user. Returns null for anyone else or without a session.
 */
export const findSetupAdministrator = async (): Promise<SetupAdministrator | null> => {
  try {
    const user: SetupAdministrator = await getAuthenticatedUser()
    if (!user.isPlatformAdmin) return null
    const { users } = await readUsersFile()
    return users.length === 1 && users[0]?.id === user.id ? user : null
  } catch {
    return null
  }
}
