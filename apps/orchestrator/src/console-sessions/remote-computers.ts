import type { ConsoleCloseReason } from './console-close-reasons';
import {
  type AttemptedComputer,
  ConnectionAttempts,
} from './connection-attempts';
import type { RemoteExchange, ServeRemoteOptions } from './remote-exchange';
import { remoteSessionNotOpen } from './ssh/ssh-file-errors';
import type { SshFiles } from './ssh/ssh-files';

/** What this needs to know about a session. */
interface RemoteSession {
  readonly id: string;
  readonly userId: string;
  /** The person is asked, also with a saved sign-in. */
  readonly askSignIn: boolean;
}

/**
 * The computers behind remote desktops, whether one stands alone or is linked
 * to a virtual machine: how often an account may try one, what a failed
 * connection says about it, and the files of the terminals that are open. Who
 * may open which, and what else ends a session, is up to its owner.
 */
export class RemoteComputers<Session extends RemoteSession> {
  private readonly attempts = new ConnectionAttempts();
  private readonly files = new Map<Session, SshFiles>();

  /** `isRelayDown` tells a connection that failed on Rebroid's side from one that the computer did not answer. */
  constructor(private readonly isRelayDown: (error: unknown) => boolean) {}

  /** Whether the account may try the computer again now. */
  allows(userId: string, computer: AttemptedComputer): boolean {
    return this.attempts.allows(userId, computer);
  }

  /** The account got a session, which opens once at most. */
  started(userId: string) {
    this.attempts.started(userId);
  }

  /** Opens the computer and serves it until the session ends. Resolves with why, or rejects with the signal's reason. */
  async serve(
    session: Session,
    computer: AttemptedComputer,
    exchange: RemoteExchange,
    options: Omit<ServeRemoteOptions, 'onFiles'>,
  ): Promise<ConsoleCloseReason> {
    const { userId, askSignIn } = session;
    let isEstablished = false;
    let isRelayUp = true;
    const reason = await exchange.serve({
      ...options,
      open: async (within) => {
        try {
          return await options.open(within);
        } catch (error) {
          isRelayUp = !this.isRelayDown(error);
          throw error;
        }
      },
      signIn: async () => (askSignIn ? null : options.signIn()),
      onFiles: (files) => this.files.set(session, files),
      onEstablished: () => {
        isEstablished = true;
        this.attempts.opened(userId, computer);
        options.onEstablished();
      },
    });
    if (isEstablished) return reason;
    // Closed, silent and speaking something else are one answer, or a typed address would make this a port scanner.
    const told =
      reason === 'upstream_failed' && isRelayUp
        ? 'remote_target_unreachable'
        : reason;
    this.attempts.notOpened(userId, computer, told);
    return told;
  }

  /** The files behind an open terminal of the account, if it is the one that was asked for. */
  filesOf(
    userId: string,
    sessionId: string,
    isAskedFor: (session: Session) => boolean,
  ): SshFiles {
    for (const [session, files] of this.files) {
      if (
        session.id === sessionId &&
        session.userId === userId &&
        isAskedFor(session)
      )
        return files;
    }
    throw remoteSessionNotOpen();
  }

  /** Forgets the files of a session that ended. */
  release(session: Session) {
    this.files.delete(session);
  }
}
