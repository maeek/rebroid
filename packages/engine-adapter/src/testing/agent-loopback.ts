import { setTimeout as delay } from 'node:timers/promises';
import {
  createAgentLink,
  createAuthority,
  loadAuthority,
  runAgent,
  type AgentAccess,
  type AgentLog,
  type AgentService,
  type AgentSession,
} from '@rebroid/agent-protocol';
import {
  serveLink,
  silentLog,
  startCable,
  testAgentIdentity,
} from '@rebroid/agent-protocol/testing';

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

/** An agent of `hostId` that serves `services`, linked over mTLS on 127.0.0.1. */
export const startAgentLoopback = async (
  hostId: string,
  services: readonly AgentService[],
  log: AgentLog = silentLog,
) => {
  const made = createAuthority(new Date());
  const authority = loadAuthority(made.certificate, made.privateKeyPem);
  let keyHash: string | null = null;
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
  const issued = testAgentIdentity(authority, hostId, cable.address);
  keyHash = issued.keyHash;
  const agent = runAgent({
    identity: issued.identity,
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
