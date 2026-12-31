import { cache } from 'react'
import 'server-only'
import { isCurrentAccountSession, readAccountSession } from './account-sessions'
import { readSessionCookie } from './session-cookie'
import { userService } from './user'

/**
 * The account that the browser of the request is signed in to, and counts the request as its activity. The account may
 * still have to change its password or set up MFA: `authorization.ts` decides what it may open.
 */
export const getSession = cache(async () => {
  const identity = readAccountSession(await readSessionCookie(), { recordActivity: true })
  const user = identity && (await userService.getUserById(identity.userId))
  // The account may have changed while it was read.
  return user && isCurrentAccountSession(user, identity) ? { user, identity } : null
})

/** For the page that asks whether it is still signed in, which is no activity. */
export const hasSession = async () => readAccountSession(await readSessionCookie()) !== null
