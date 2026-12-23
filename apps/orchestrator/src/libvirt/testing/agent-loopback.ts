import { generateKeyPairSync } from 'node:crypto';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import {
  createAgentLink,
  createAuthority,
  issueAgentCertificate,
  loadAuthority,
  runAgent,
  sha256,
  type AgentLog,
} from '@rebroid/agent-protocol';
import { serveLink } from '@rebroid/agent-protocol/testing';
import {
  createRemoteLibvirt,
  libvirtAgentService,
  routedLibvirtPorts,
  type LibvirtHost,
  type LibvirtPorts,
} from '@rebroid/libvirt-adapter';
import {
  LibvirtAdapterError,
  type HostId,
  type InventoryChange,
  type LibvirtInventoryEventsPort,
} from '@rebroid/libvirt-adapter/contracts';
import { until } from '@rebroid/libvirt-adapter/testing';

const silent: AgentLog = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** A TCP connection to `port` that a test can cut and restore. */
export const startCable = async (port: number) => {
  const sockets = new Set<Socket>();
  let whole = true;
  const cable = createServer((near) => {
    if (!whole) {
      near.destroy();
      return;
    }
    const far = connect(port, '127.0.0.1');
    for (const [socket, other] of [
      [near, far],
      [far, near],
    ]) {
      sockets.add(socket);
      socket.setNoDelay(true);
      socket.on('error', () => undefined);
      socket.on('close', () => {
        sockets.delete(socket);
        other.destroy();
      });
      socket.pipe(other);
    }
  });
  await new Promise<void>((resolve) =>
    cable.listen(0, '127.0.0.1', () => resolve()),
  );
  const cut = () => {
    whole = false;
    for (const socket of sockets) socket.destroy();
  };
  return {
    address: `http://127.0.0.1:${(cable.address() as AddressInfo).port}`,
    cut,
    restore: () => {
      whole = true;
    },
    close: async () => {
      cut();
      await new Promise((resolve) => cable.close(resolve));
    },
  };
};

export interface AgentLoopback {
  /** Over the remote hosts. `NotFound` for any other id. */
  ports: LibvirtPorts;
  events: LibvirtInventoryEventsPort;
  remote(hostId: HostId): LibvirtHost;
  cut(hostId: HostId): void;
  /** The agent connects again within about two seconds of a short cut. */
  restore(hostId: HostId): void;
  close(): Promise<void>;
}

/**
 * Puts each host behind an agent of its own, linked over mTLS on 127.0.0.1,
 * and resolves once all are connected. `asAgent` runs what belongs to an
 * agent's process, for a test that gives it something of its own, like a clock.
 */
export const startAgentLoopback = async (
  hosts: readonly LibvirtHost[],
  asAgent: <T>(work: () => T) => T = (work) => work(),
): Promise<AgentLoopback> => {
  const made = createAuthority(new Date());
  const authority = loadAuthority(made.certificate, made.privateKeyPem);
  const keys = new Map<HostId, string>();
  const link = createAgentLink({
    authority,
    log: silent,
    directory: {
      find: async (hostId) => ({
        keyHash: keys.get(hostId) ?? null,
        enrolmentKeyHash: null,
      }),
      claimToken: async () => null,
      promote: async () => false,
    },
  });
  const served = await serveLink(link);

  const listeners = new Set<(change: InventoryChange) => void>();
  const members = new Map<
    HostId,
    {
      remote: LibvirtHost;
      cable: Awaited<ReturnType<typeof startCable>>;
      agent: ReturnType<typeof runAgent>;
    }
  >();
  for (const host of hosts) {
    const { hostId } = host;
    const { publicKey, privateKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    keys.set(hostId, sha256(publicKey.export({ type: 'spki', format: 'der' })));
    const remote = createRemoteLibvirt({ hostId, agents: link });
    remote.subscribe((event) => {
      if (event.type !== 'change') return;
      for (const listener of listeners) listener(event.change);
    });
    remote.start();
    const cable = await startCable(served.port);
    const agent = asAgent(() =>
      runAgent({
        identity: {
          certificate: issueAgentCertificate(authority, { hostId, publicKey }),
          ca: authority.certificate,
          privateKey: privateKey
            .export({ type: 'pkcs8', format: 'pem' })
            .toString(),
          address: cable.address,
          tokenHash: '',
        },
        version: 'v0.0.0-test',
        services: [libvirtAgentService(host)],
        log: silent,
      }),
    );
    members.set(hostId, { remote, cable, agent });
  }

  const member = (hostId: HostId) => {
    const found = members.get(hostId);
    if (!found) throw new LibvirtAdapterError('NotFound');
    return found;
  };
  const loopback: AgentLoopback = {
    ports: routedLibvirtPorts((hostId) => member(hostId).remote.ports),
    events: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    remote: (hostId) => member(hostId).remote,
    cut: (hostId) => member(hostId).cable.cut(),
    restore: (hostId) => member(hostId).cable.restore(),
    close: async () => {
      await Promise.all(
        [...members.values()].map(async ({ remote, cable, agent }) => {
          await remote.stop();
          await cable.close();
          await agent.stop(0);
        }),
      );
      await link.close();
      await served.close();
    },
  };
  try {
    for (const { remote } of members.values()) {
      await until(
        `host ${remote.hostId} to connect`,
        () => remote.state().state === 'connected',
        10_000,
      );
    }
  } catch (error) {
    await loopback.close();
    throw error;
  }
  return loopback;
};
