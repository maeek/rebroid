import type { ConsoleCloseReason } from './console-close-reasons';
import {
  type AttemptedComputer,
  ConnectionAttempts,
} from './connection-attempts';
import type {
  RemoteDesktopAttempt,
  RemoteDesktopCheck,
} from '@rebroid/core/contracts/remote-desktops';
import { RecentAttempts } from './recent-attempts';
import { checkRemoteComputer, type RemoteCheckOptions } from './remote-check';
import type { RemoteExchange, ServeRemoteOptions } from './remote-exchange';
import { remoteSessionNotOpen } from './ssh/ssh-file-errors';
import type { SshFiles } from './ssh/ssh-files';

/** The server chooses their names. */
const maxMethods = 8;
const isMethodName = (name: string) => /^[\w.@-]{1,64}$/.test(name);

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
 * connection or a check says about it, and the files of the terminals that are open. Who
 * may open which, and what else ends a session, is up to its owner.
 */
export class RemoteComputers<Session extends RemoteSession> {
  private readonly attempts = new ConnectionAttempts();
  private readonly recent = new RecentAttempts();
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

  /** The account's last connections to the computer, the newest first. */
  recentAttempts(
    userId: string,
    computer: AttemptedComputer,
  ): RemoteDesktopAttempt[] {
    return this.recent.of(userId, computer);
  }

  /** Finds out why the computer cannot be used, or that it can. It counts as a session, because it tells as much. */
  async check(
    userId: string,
    computer: AttemptedComputer,
    options: Omit<RemoteCheckOptions, 'isRelayDown'>,
  ): Promise<RemoteDesktopCheck> {
    this.started(userId);
    const { reason, check } = await checkRemoteComputer({
      ...options,
      isRelayDown: this.isRelayDown,
    });
    // One that finds nothing forgives no failures: it says nothing about a password.
    if (reason) this.attempts.notOpened(userId, computer, reason);
    return check;
  }

  /** Opens the computer and serves it until the session ends. Resolves with why, or rejects with the signal's reason. */
  async serve(
    session: Session,
    computer: AttemptedComputer,
    exchange: RemoteExchange,
    options: Omit<ServeRemoteOptions, 'onFiles' | 'onMethods'>,
  ): Promise<ConsoleCloseReason> {
    const { userId, askSignIn } = session;
    let isEstablished = false;
    let isRelayUp = true;
    let isConnected = false;
    let methods: readonly string[] | null = null;
    const reason = await exchange.serve({
      ...options,
      open: async (within) => {
        try {
          const stream = await options.open(within);
          isConnected = true;
          return stream;
        } catch (error) {
          isRelayUp = !this.isRelayDown(error);
          throw error;
        }
      },
      signIn: async () => (askSignIn ? null : options.signIn()),
      onFiles: (files) => this.files.set(session, files),
      onMethods: (offered) => {
        methods = offered.slice(0, maxMethods).filter(isMethodName);
      },
      onEstablished: () => {
        isEstablished = true;
        this.attempts.opened(userId, computer);
        this.recent.add(userId, computer, null, methods);
        options.onEstablished();
      },
    });
    if (isEstablished) return reason;
    const unexplained = isConnected
      ? 'remote_handshake_failed'
      : 'remote_target_unreachable';
    const told =
      reason === 'upstream_failed' && isRelayUp ? unexplained : reason;
    this.attempts.notOpened(userId, computer, told);
    this.recent.add(userId, computer, told, methods);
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
