import type { Duplex } from 'node:stream';
import { isIP } from 'node:net';
import {
  type RemoteDesktopCheckStep,
  remoteDesktopCheckSteps,
  type RemoteDesktopProtocol,
} from '@rebroid/core/contracts/remote-desktop-values';
import type { RemoteDesktopCheck } from '@rebroid/core/contracts/remote-desktops';
import { readExact } from '@rebroid/rfb';
import type { ConsoleCloseReason } from './console-close-reasons';
import { ConsoleFailure } from './console-failure';
import { lookAtRdpServer } from './rdp/rdp-handshake';
import type { ServerIdentity } from './server-identity';
import { lookAtSshServer } from './ssh/ssh-shell';

/** For everything. The relay alone may take 15 seconds to connect. */
const checkMs = 25_000;
/** The longest text of a computer that is shown. */
const maxText = 100;
const rfbVersion = /^RFB \d{3}\.\d{3}\n$/;
const rfbVersionBytes = 12;

export interface RemoteCheckOptions {
  protocol: RemoteDesktopProtocol;
  /** Null for the address that a machine's host finds. */
  host: string | null;
  /** Opens the connection, or fails with a `ConsoleFailure` when it knows why. */
  open: (signal: AbortSignal) => Promise<Duplex>;
  identity: ServerIdentity;
  /** An error that says nothing about the computer. The check fails with it. */
  isRelayDown: (error: unknown) => boolean;
}

/** What is known about the computer by the time that the check ends. */
type Findings = Pick<RemoteDesktopCheck, 'algorithms' | 'server'>;

interface LookOptions {
  open: RemoteCheckOptions['open'];
  identity: Pick<ServerIdentity, 'accepts' | 'view'>;
  signal: AbortSignal;
  found: Findings;
}

/** Goes as far as a sign-in would start. */
const looks: Readonly<
  Record<RemoteDesktopProtocol, (options: LookOptions) => Promise<void>>
> = {
  ssh: ({ found, ...options }) =>
    lookAtSshServer({
      ...options,
      onServer: ({ software, algorithms }) => {
        found.server = software;
        found.algorithms = algorithms;
      },
    }),
  rdp: async ({ open, identity, signal, found }) => {
    const { fingerprint, name } = await lookAtRdpServer(
      await open(signal),
      signal,
    );
    found.server = name;
    if (!(await identity.accepts(fingerprint)))
      throw new ConsoleFailure('identity_changed');
  },
  vnc: async ({ open, signal, found }) => {
    const stream = await open(signal);
    stream.on('error', () => undefined);
    try {
      const version = (
        await readExact(stream, rfbVersionBytes, signal)
      ).toString('latin1');
      if (!rfbVersion.test(version))
        throw new ConsoleFailure('remote_handshake_failed');
      found.server = version.trim();
    } finally {
      stream.destroy();
    }
  },
};

const stepOf = (
  reason: ConsoleCloseReason,
  isConnected: boolean,
): RemoteDesktopCheckStep => {
  switch (reason) {
    case 'remote_name_unknown':
      return 'name';
    case 'remote_target_not_allowed':
    case 'remote_own_address':
    case 'remote_container_address':
    case 'remote_reserved_address':
      return 'address';
    case 'identity_changed':
      return 'identity';
    default:
      return isConnected ? 'protocol' : 'port';
  }
};

/** The reason that a session would end with. */
const reasonOf = (error: unknown, isConnected: boolean): ConsoleCloseReason => {
  if (
    error instanceof ConsoleFailure &&
    error.closeReason !== 'upstream_failed'
  )
    return error.closeReason;
  return isConnected ? 'remote_handshake_failed' : 'remote_target_unreachable';
};

const stepsOf = (
  reason: ConsoleCloseReason | null,
  isConnected: boolean,
  notLookedAt: ReadonlySet<RemoteDesktopCheckStep>,
): RemoteDesktopCheck['steps'] => {
  const failed = reason && stepOf(reason, isConnected);
  const end = failed
    ? remoteDesktopCheckSteps.indexOf(failed)
    : remoteDesktopCheckSteps.length;
  return remoteDesktopCheckSteps.map((step, index) => {
    if (step === failed) return { step, state: 'failed' };
    const isSkipped = index > end || notLookedAt.has(step);
    return { step, state: isSkipped ? 'skipped' : 'passed' };
  });
};

/** Finds out how far a connection to a computer gets. It signs in to nothing and trusts nothing. */
export const checkRemoteComputer = async ({
  protocol,
  host,
  open,
  identity,
  isRelayDown,
}: RemoteCheckOptions): Promise<{
  reason: ConsoleCloseReason | null;
  check: RemoteDesktopCheck;
}> => {
  const signal = AbortSignal.timeout(checkMs);
  const startedAt = performance.now();
  const { pinned } = await identity.view();
  const found: Findings = { server: null, algorithms: null };
  let connectMs: number | null = null;
  let fingerprint: string | null = null;
  let reason: ConsoleCloseReason | null = null;
  try {
    await looks[protocol]({
      signal,
      found,
      open: async (within) => {
        const stream = await open(within);
        connectMs ??= Math.round(performance.now() - startedAt);
        return stream;
      },
      identity: {
        view: () => identity.view(),
        accepts: (shown) => {
          fingerprint = shown;
          return identity.accepts(shown);
        },
      },
    });
  } catch (error) {
    if (isRelayDown(error)) throw error;
    reason = reasonOf(error, connectMs !== null);
  }
  const notLookedAt = new Set<RemoteDesktopCheckStep>();
  if (host === null) notLookedAt.add('address');
  if (host === null || isIP(host)) notLookedAt.add('name');
  // The first session trusts what it is shown.
  if (pinned === null || protocol === 'vnc') notLookedAt.add('identity');
  return {
    reason,
    check: {
      checkedAt: new Date().toISOString(),
      problem: reason,
      steps: stepsOf(reason, connectMs !== null, notLookedAt),
      connectMs,
      server: found.server?.slice(0, maxText) || null,
      algorithms: found.algorithms,
      fingerprint,
    },
  };
};
