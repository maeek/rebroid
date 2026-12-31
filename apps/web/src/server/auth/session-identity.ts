import 'server-only'

/** One sign-in of an account, as a stored session names it. */
export type AccountSessionIdentity = {
  userId: string
  sessionId: string
  sessionVersion: number
}
