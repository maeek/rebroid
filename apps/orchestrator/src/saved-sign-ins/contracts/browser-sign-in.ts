import type { RemoteDesktopSession } from '@rebroid/core/contracts/remote-desktops';
import type { OpenedSignIn } from './saved-sign-ins.port';

/**
 * What a browser needs to sign in to RDP, which it does itself. It is the
 * caller's own sign-in, answered only with the session that it is for. Null
 * when something is missing, so that the person is asked.
 */
export const browserSignInOf = (
  signIn: OpenedSignIn | null,
): RemoteDesktopSession['signIn'] =>
  signIn?.username && signIn.password
    ? {
        username: signIn.username,
        domain: signIn.domain,
        password: signIn.password,
      }
    : null;
