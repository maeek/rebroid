import type { Duplex } from 'node:stream';
import { Client, type ClientChannel } from 'ssh2';
import type { TerminalBackend } from '../../common/terminal/terminal-stream';
import { ConsoleFailure } from '../console-failure';
import type { ServerIdentity } from '../server-identity';
import type { SignInExchange } from '../sign-in-exchange';
import { useCertificates } from './ssh-certificate';
import {
  algorithmsOf,
  familyOfKey,
  hostKeyFamilies,
  hostKeyFingerprint,
  type HostKeyFamily,
} from './ssh-host-keys';
import { SshFiles } from './ssh-files';
import { SshShellStream } from './ssh-shell-stream';
import { SshSignIn } from './ssh-sign-in';

const keepaliveIntervalMs = 30_000;
const missedKeepalives = 3;
/** How long a goodbye may take to reach the server. */
const closeGraceMs = 1_000;
const defaultSize = { cols: 80, rows: 24 };
/**
 * What may wait for a server that does not read. ssh2 answers its requests
 * without looking at that, so a server that only asks would fill the memory.
 */
const maxUnsentBytes = 1024 * 1024;

export interface SshShell extends TerminalBackend {
  /** The files of the account, on the same connection. */
  files: SshFiles;
  /** Ends the shell and its connection. Resolves with the exit code, null without one. */
  close(): Promise<number | null>;
}

/** An account of an SSH server that is signed in without a terminal. */
export interface SshFilesConnection {
  files: SshFiles;
  /** Resolves once the connection is gone, whoever ended it. */
  ended: Promise<void>;
  close(): Promise<void>;
}

export interface SshConnectOptions {
  /** Opens a connection. Called again when a trusted key is of another type than the server shows first. */
  open: (signal: AbortSignal) => Promise<Duplex>;
  exchange: SignInExchange;
  identity: ServerIdentity;
}

export interface SshShellOptions extends SshConnectOptions {
  /** Runs in the terminal instead of the user's shell. */
  command?: string;
}

// ---- the server's key ----

/**
 * The type of the key behind each trusted fingerprint, which does not say it
 * itself. Offered first, so that a server which got another key in the
 * meantime still shows the trusted one.
 */
const knownFamilies = new Map<string, HostKeyFamily>();
const maxKnownFamilies = 1_000;

const rememberFamily = (fingerprint: string, family: HostKeyFamily) => {
  if (knownFamilies.size >= maxKnownFamilies) knownFamilies.clear();
  knownFamilies.set(fingerprint, family);
};

/** The server showed a key that is not the trusted one. */
class HostKeyMismatch extends Error {
  constructor(
    readonly fingerprint: string,
    readonly family: HostKeyFamily | null,
  ) {
    super('The host key is not the trusted one.');
    this.name = 'HostKeyMismatch';
  }
}

// ---- one connection ----

/** Ends a connection to a server that takes nothing. */
const endWhenOverfull = (stream: Duplex) => {
  if (stream.writableLength > maxUnsentBytes) stream.destroy();
};

/**
 * ssh2 hands out a channel only once its shell runs. A server can break its
 * error output before that, and an error that nobody listens to ends this
 * process, so the listener is there from the start.
 */
const guardChannels = (client: Client) => {
  const { _chanMgr: channels } = client as unknown as {
    _chanMgr: { update: (id: number, channel: ClientChannel) => void };
  };
  const update = channels.update.bind(channels);
  channels.update = (id, channel) => {
    channel.stderr.on('error', () => undefined);
    // The channel of files fails when the server breaks SFTP.
    channel.on('error', () => undefined);
    update(id, channel);
  };
};

/** What a connection is for: starts it once the person is signed in. */
type Start<T> = (
  client: Client,
  started: (error: Error | undefined, value: T) => void,
) => void;

/** What an SSH server tells before anybody signs in. */
export interface SshServerView {
  /** Its own name for itself, such as `OpenSSH_9.6p1`. */
  software: string | null;
  /** Null until both ends agreed. */
  algorithms: { keyExchange: string; hostKey: string; cipher: string } | null;
}

interface AttemptOptions<T> {
  stream: Duplex;
  families: readonly HostKeyFamily[];
  exchange: Pick<SignInExchange, 'failsAs' | 'signal'>;
  identity: Pick<ServerIdentity, 'accepts' | 'pin'>;
  pinned: string | null;
  /** Makes the steps of the sign-in. `fail` ends the connection. */
  signInWith: (
    fail: (error: unknown) => void,
  ) => Pick<SshSignIn, 'forget' | 'next'>;
  onServer?: (server: SshServerView) => void;
  start: Start<T>;
  /** The server has the trusted key. */
  onTrusted: () => void;
}

const failureOf = (error: Error & { level?: string }): Error => {
  if (error.level === 'client-authentication') {
    return new ConsoleFailure('sign_in_refused');
  }
  return error.level === 'handshake' && error.message.includes('no matching')
    ? new ConsoleFailure('remote_no_common_algorithm')
    : error;
};

/** Signs in on a connection and starts what it is for. On failure nothing of it stays open. */
const connect = <T>({
  stream,
  families,
  exchange,
  identity,
  pinned,
  signInWith,
  onServer = () => undefined,
  start,
  onTrusted,
}: AttemptOptions<T>): Promise<{ client: Client; started: T }> =>
  new Promise((resolve, reject) => {
    const { signal } = exchange;
    const client = new Client();
    let shown: { fingerprint: string; family: HostKeyFamily | null } | null =
      null;
    let settled = false;
    let hasSignedIn = false;
    const settle = () => {
      settled = true;
      signal.removeEventListener('abort', onAbort);
      signIn.forget();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settle();
      stream.destroy();
      reject(error as Error);
    };
    const onAbort = () => fail(signal.reason);
    const signIn = signInWith(fail);
    const tellServer = (algorithms: SshServerView['algorithms']) => {
      // ssh2 keeps it to itself.
      const { _remoteVer: software } = client as unknown as {
        _remoteVer?: string;
      };
      onServer({ software: software ?? null, algorithms });
    };

    client.on('handshake', ({ kex, serverHostKey, cs }) =>
      tellServer({
        keyExchange: kex,
        hostKey: serverHostKey,
        cipher: cs.cipher,
      }),
    );
    // It stays for good: ssh2 may still report the end of a connection that nobody waits for.
    client.on('error', (error: Error & { level?: string }) => {
      if (error.level === 'handshake') tellServer(null);
      fail(failureOf(error));
      // After it ssh2 only closes its own half.
      stream.destroy();
    });
    client.on('end', () => stream.destroy());
    client.on('close', () => fail(new Error('The SSH connection closed.')));
    // The account needs a new password first, which a terminal of the server's own has to ask for.
    client.on('change password', () =>
      fail(new ConsoleFailure('sign_in_refused')),
    );
    client.on('ready', () => {
      if (settled) return;
      // ssh2 also believes a server that lets in before anybody asked, whose key would not be pinned then.
      if (!hasSignedIn) {
        fail(new Error('The SSH server skipped the sign-in.'));
        return;
      }
      signIn.forget();
      exchange.failsAs = 'upstream_failed';
      try {
        start(client, (error, started) => {
          if (error) {
            fail(new ConsoleFailure('remote_session_refused'));
            return;
          }
          if (settled) return;
          settle();
          resolve({ client, started });
        });
      } catch (error) {
        fail(error);
      }
    });
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    client.connect({
      sock: stream,
      // Each step of the sign-in names the user, who is not asked before the key is trusted.
      username: '',
      // The exchange has the deadline.
      readyTimeout: 0,
      keepaliveInterval: keepaliveIntervalMs,
      keepaliveCountMax: missedKeepalives,
      algorithms: {
        // The server chooses its prime. Node tests it on the one thread that serves everybody, for more than ten seconds.
        kex: {
          append: [],
          prepend: [],
          remove: 'diffie-hellman-group-exchange-sha256',
        },
        serverHostKey: families.flatMap(algorithmsOf),
        compress: ['none'],
      },
      hostVerifier: (key: Buffer) => {
        const fingerprint = hostKeyFingerprint(key);
        // A connection renews its keys, and the server must stay the same.
        const expected = shown?.fingerprint ?? pinned;
        if (!shown) tellServer(null);
        shown = { fingerprint, family: familyOfKey(key) };
        if (expected === null || expected === fingerprint) return true;
        fail(new HostKeyMismatch(fingerprint, shown.family));
        return false;
      },
      authHandler: (left, _partial, next) => {
        const step = async () => {
          // Only here did the server prove that it has the key, and nothing secret was sent.
          if (left === null && shown) {
            const { fingerprint, family } = shown;
            if (
              !(await identity.accepts(fingerprint)) ||
              !(await identity.pin(fingerprint))
            ) {
              throw new ConsoleFailure('identity_changed');
            }
            if (family) rememberFamily(fingerprint, family);
            onTrusted();
          }
          const method = await signIn.next(left);
          hasSignedIn = true;
          next(method);
        };
        step().catch(fail);
      },
    });
    client.setNoDelay(true);
    guardChannels(client);
    useCertificates(client);
    stream.on('data', () => endWhenOverfull(stream));
  });

const closeConnection = (client: Client, stream: Duplex): Promise<void> =>
  new Promise((resolve) => {
    if (stream.destroyed) {
      resolve();
      return;
    }
    const timer = setTimeout(() => stream.destroy(), closeGraceMs);
    stream.once('finish', () => stream.destroy());
    stream.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    client.end();
  });

/**
 * Connects to an SSH server: checks and pins the server's key, then signs in,
 * then starts what it is for. It offers the server nothing: no forwarding, no
 * agent and no files of its own.
 *
 * Fails with a `ConsoleFailure`, or with an error that `exchange.reasonOf`
 * knows the reason of. Nothing stays open then.
 */
const openSsh = async <T>({
  open,
  exchange,
  identity,
  signInWith,
  onServer,
  start,
}: Pick<SshConnectOptions, 'open'> &
  Pick<AttemptOptions<T>, 'exchange' | 'onServer' | 'signInWith' | 'start'> & {
    identity: Pick<ServerIdentity, 'accepts' | 'pin' | 'view'>;
  }): Promise<{
  client: Client;
  stream: Duplex;
  started: T;
}> => {
  const { pinned } = await identity.view();
  const known = pinned === null ? undefined : knownFamilies.get(pinned);
  let families: HostKeyFamily[] = known
    ? [known, ...hostKeyFamilies.filter((family) => family !== known)]
    : [...hostKeyFamilies];
  let mismatch: HostKeyMismatch | null = null;
  for (;;) {
    let isTrusted = false;
    try {
      const stream = await open(exchange.signal);
      // Whoever reads it sees that it failed, and nobody may be reading yet.
      stream.on('error', () => undefined);
      const connected = await connect({
        stream,
        families,
        exchange,
        identity,
        pinned,
        signInWith,
        onServer,
        start,
        onTrusted: () => {
          isTrusted = true;
        },
      });
      return { ...connected, stream };
    } catch (error) {
      if (exchange.signal.aborted || isTrusted) throw error;
      if (error instanceof HostKeyMismatch) {
        mismatch ??= error;
        const { family } = error;
        families = families.filter((other) => other !== family);
        // It may have the trusted key as well, of another type.
        if (family !== null && families.length > 0) continue;
      }
      // Without a mismatch before, the connection itself failed.
      if (!mismatch) throw error;
      await identity.accepts(mismatch.fingerprint);
      throw new ConsoleFailure('identity_changed');
    }
  }
};

// ---- a look at the server ----

/** The server has the trusted key, or none is trusted yet, and nobody signs in. */
class OnlyLooked extends Error {}

/**
 * Connects to an SSH server as a session does, and leaves before the sign-in.
 * It pins nothing. `onServer` is also called when it fails, with what is known
 * by then. Fails with a `ConsoleFailure` when it is known why.
 */
export const lookAtSshServer = async ({
  open,
  signal,
  identity,
  onServer,
}: Pick<SshConnectOptions, 'open'> & {
  signal: AbortSignal;
  identity: Pick<ServerIdentity, 'accepts' | 'view'>;
  onServer: (server: SshServerView) => void;
}): Promise<void> => {
  try {
    await openSsh<never>({
      open,
      exchange: { signal, failsAs: 'upstream_failed' },
      identity: {
        view: () => identity.view(),
        accepts: (fingerprint) => identity.accepts(fingerprint),
        pin: async () => true,
      },
      signInWith: () => ({
        next: () => Promise.reject(new OnlyLooked()),
        forget: () => undefined,
      }),
      onServer,
      start: () => undefined,
    });
  } catch (error) {
    if (!(error instanceof OnlyLooked)) throw error;
  }
};

// ---- the files alone ----

/** Signs in and opens no terminal, for an account that needs its files only. */
export const openSshFiles = async (
  options: SshConnectOptions,
): Promise<SshFilesConnection> => {
  const { client, stream } = await openSsh<null>({
    ...options,
    signInWith: (fail) => new SshSignIn(options.exchange, fail),
    start: (_client, started) => started(undefined, null),
  });
  return {
    files: new SshFiles(client),
    ended: new Promise((resolve) => {
      if (stream.destroyed) resolve();
      else stream.once('close', resolve);
    }),
    close: () => closeConnection(client, stream),
  };
};

// ---- the shell ----

/** Opens the user's shell on an SSH server, or the command in its place. */
export const openSshShell = async (
  options: SshShellOptions,
): Promise<SshShell> => {
  const { command, exchange } = options;
  const {
    client,
    stream: connection,
    started: channel,
  } = await openSsh<ClientChannel>({
    ...options,
    signInWith: (fail) => new SshSignIn(exchange, fail, command),
    start: (signedIn, started) => {
      const terminal = {
        term: 'xterm-256color',
        ...(exchange.terminalSize ?? defaultSize),
      };
      if (command) signedIn.exec(command, { pty: terminal }, started);
      else signedIn.shell(terminal, started);
    },
  });
  const stream = new SshShellStream(client, channel, connection);
  return {
    stream,
    files: new SshFiles(client),
    resize: (cols, rows) => {
      channel.setWindow(rows, cols, 0, 0);
      endWhenOverfull(connection);
      return Promise.resolve();
    },
    close: async () => {
      stream.destroy();
      await closeConnection(client, connection);
      return stream.exitCode;
    },
  };
};
