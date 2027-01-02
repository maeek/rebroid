import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type {
  ConsoleSession,
  ConsoleSessionData,
} from '../../console-sessions/console-session.store';

/** The path of a session's browser WebSocket, behind the edge's `/console/remote/sessions/` location. */
export const remoteDesktopSessionsPath = '/console/remote/sessions';

/** A person's session on one remote desktop. */
export interface RemoteDesktopSessionData extends ConsoleSessionData {
  /** The sign-in the session was made for. */
  readonly accountSessionId: string;
  readonly desktopId: string;
  readonly ownerUserId: string;
  /** The host that connects. */
  readonly hostId: string;
  /** What the browser's client speaks. An entry with another one by now ends the session. */
  readonly protocol: RemoteDesktopProtocol;
  /** The person is asked, also with a saved sign-in. */
  readonly askSignIn: boolean;
}

export type RemoteDesktopSession = ConsoleSession<RemoteDesktopSessionData>;

/** The limit for one target counts each account on its own, so that an administrator takes no place of the owner. */
export const targetKeyOf = (userId: string, desktopId: string) =>
  JSON.stringify([userId, desktopId]);
