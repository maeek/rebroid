import { defaultConnectionOptions, type ConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'

/** A connection that asks for the sign-in each time and keeps every setting as it comes. */
export const plainConnectionAccess: ConnectionAccess = {
  username: '',
  options: defaultConnectionOptions,
  signInId: null
}
