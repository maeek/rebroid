import type { AccountSession } from './account-session'
import type { PublicUser } from './auth-user'

/** What the panel beside the list of users reads about one of them. */
export interface UserGlance extends Pick<PublicUser, 'isPlatformAdmin' | 'effectivePermissions' | 'createdAt'> {
  quotas: PublicUser['effectiveQuotas']
  /** Null for an account that nobody has used yet. */
  lastActiveAt: string | null
  sessions: Omit<AccountSession, 'current'>[]
}

/** A member of a group, for the panel beside the list of groups. */
export type GroupMember = Pick<PublicUser, 'id' | 'name' | 'username' | 'disabled'>
