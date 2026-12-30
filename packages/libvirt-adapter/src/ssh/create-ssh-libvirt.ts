import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import type { LibvirtHostConnection } from '../connection/host-connection';
import {
  noHostMetrics,
  type HostMetricsSink,
} from '../connection/host-metrics';
import {
  ConnectDeadlineError,
  HostConnectError,
} from '../connection/host-reasons';
import { openWithin } from '../connection/host-transport';
import type { ShrinkPng } from '../console/screen-picture';
import type { HostConsoleStatus } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import { createDirectLibvirt } from '../direct-libvirt';
import type { LibvirtHost } from '../libvirt-host';
import { adapterLogger } from '../log';
import {
  SshConsoleSockets,
  type SshConsoleMetrics,
} from './ssh-console-sockets';
import {
  SshHostTransport,
  type SshHostAddress,
  type SshHostKeys,
  type SshOpeners,
} from './ssh-host-transport';

const SESSION_DEADLINE_MS = 10_000;

/** What an SSH host reports. */
export type SshLibvirtMetrics = HostMetricsSink & SshConsoleMetrics;

/** A libvirt host this process reaches over SSH. */
export interface SshLibvirtHost extends LibvirtHost {
  /**
   * Makes the next connect attempt now instead of after the wait, also with a
   * new key the host rejected before. Resolves when that attempt ended.
   */
  reconnect(): Promise<void>;
  /** What the console transport knows about the host. */
  consoleStatus(): HostConsoleStatus;
}

export interface SshLibvirtOptions {
  hostId: HostId;
  address: SshHostAddress;
  keys: SshHostKeys;
  /** Without it, the pictures of screens are made small on this thread. */
  shrinkPng?: ShrinkPng;
  metrics?: SshLibvirtMetrics;
  /** Tests only: replaces what opens the SSH connections. */
  openers?: SshOpeners;
}

const noMetrics: SshLibvirtMetrics = {
  ...noHostMetrics,
  consoleSshSession: () => undefined,
  consoleSshChannel: () => undefined,
};

/** Opens the SSH session of the host's consoles, while the host is connected. */
export const openConsoleSession = async (
  hostId: HostId,
  connection: Pick<LibvirtHostConnection, 'state' | 'drop'>,
  transport: Pick<SshHostTransport, 'openSession'>,
): Promise<SshSession> => {
  if (connection.state.state !== 'connected') {
    throw new LibvirtAdapterError('HostUnavailable');
  }
  try {
    return await openWithin(
      (signal) => transport.openSession(signal),
      SESSION_DEADLINE_MS,
    );
  } catch (error) {
    if (error instanceof ConnectDeadlineError) {
      throw new LibvirtAdapterError('Timeout');
    }
    if (
      error instanceof HostConnectError &&
      error.state === 'host-key-changed'
    ) {
      // The key the host presents is not the pinned one: nothing may stay connected to it, and the reconnect reports it.
      connection.drop();
      throw new LibvirtAdapterError('HostUnavailable');
    }
    adapterLogger(`LibvirtHost[${hostId}]`).warn(
      `The SSH session for consoles failed: ${rawErrorDetail(error)}`,
    );
    const kind = libvirtErrorKind(error);
    throw new LibvirtAdapterError(
      kind === 'Denied' || kind === 'Timeout' ? kind : 'ConnectionLost',
    );
  }
};

/** The libvirt daemon of another machine, reached over SSH. */
export const createSshLibvirt = ({
  hostId,
  address,
  keys,
  shrinkPng,
  metrics = noMetrics,
  openers,
}: SshLibvirtOptions): SshLibvirtHost => {
  const transport = new SshHostTransport(address, keys, openers);
  const consoles = new SshConsoleSockets(
    hostId,
    () => openConsoleSession(hostId, connection, transport),
    metrics,
  );
  const { host, connection } = createDirectLibvirt({
    hostId,
    transport,
    consoleSockets: consoles,
    guestSockets: {
      transport: consoles.transport,
      open: (guest, port, signal) => consoles.openGuest(guest, port, signal),
    },
    shrinkPng,
    metrics,
  });
  return {
    ...host,
    async stop() {
      await Promise.all([host.stop(), consoles.close()]);
    },
    async reconnect() {
      transport.retryNow();
      await connection.reconnectNow();
    },
    consoleStatus: () => consoles.status(),
  };
};
