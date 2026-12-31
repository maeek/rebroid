import { sendBff } from './bff'
import type { PasswordSignIn, SignInResult } from '@/shared/contracts/sign-in'

export const signInWithPassword = (credentials: PasswordSignIn) =>
  sendBff<SignInResult>('/api/auth/sign-in', credentials)

/** Ends the session of this browser and loads `path`, or this page anew, which then leads to the login page. */
export const signOut = async (path?: string) => {
  await sendBff<null>('/api/auth/sign-out', {})
  if (path) window.location.assign(path)
  else window.location.reload()
}
