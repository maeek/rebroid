import { generateKeyPairSync } from 'node:crypto';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createAgentLink,
  createAuthority,
  issueAgentCertificate,
  loadAuthority,
  runAgent,
  sha256,
  type AgentAccess,
  type AgentLog,
  type AgentService,
  type AgentSession,
} from '@rebroid/agent-protocol';
import { serveLink } from '@rebroid/agent-protocol/testing';

export const silentLog: AgentLog = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Waits until `read` answers with something truthy, looking every 10 ms. */
export const until = async <T>(
  what: string,
  read: () => T | undefined | null | false,
): Promise<T> => {
  const deadline = performance.now() + 10_000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (performance.now() > deadline)
      throw new Error(`Timed out waiting for ${what}.`);
    await delay(10);
  }
};

/** A TCP connection to `port` that a test can cut and restore. */
const startCable = async (port: number) => {
  const sockets = new Set<Socket>();
  let isWhole = true;
  const cable = createServer((near) => {
    if (!isWhole) {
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
    isWhole = false;
    for (const socket of sockets) socket.destroy();
  };
  return {
    address: `http://127.0.0.1:${(cable.address() as AddressInfo).port}`,
    cut,
    restore: () => {
      isWhole = true;
    },
    close: async () => {
      cut();
      await new Promise((resolve) => cable.close(resolve));
    },
  };
};

/** An agent of `hostId` that serves `services`, linked over mTLS on 127.0.0.1. */
export const startAgentLoopback = async (
  hostId: string,
  services: readonly AgentService[],
  log: AgentLog = silentLog,
) => {
  const made = createAuthority(new Date());
  const authority = loadAuthority(made.certificate, made.privateKeyPem);
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const keyHash = sha256(publicKey.export({ type: 'spki', format: 'der' }));
  const link = createAgentLink({
    authority,
    log: silentLog,
    directory: {
      find: async () => ({ keyHash, enrolmentKeyHash: null }),
      claimToken: async () => null,
      promote: async () => false,
    },
  });
  const served = await serveLink(link);
  const cable = await startCable(served.port);
  const agent = runAgent({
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
    services,
    log,
  });

  let session: AgentSession | null = null;
  const agents: AgentAccess = {
    accept: (id, listener) =>
      link.accept(id, (status) => {
        session = status.status === 'connected' ? status.session : null;
        listener(status);
      }),
  };
  return {
    agents,
    /** The open session of the agent, for calls that no port makes. */
    session: () => until('the agent to connect', () => session),
    cut: cable.cut,
    /** The agent connects again within a few seconds. */
    restore: cable.restore,
    close: async () => {
      await cable.close();
      await agent.stop(0);
      await link.close();
      await served.close();
    },
  };
};
