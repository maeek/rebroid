import {
  type AgentDirectory,
  type AgentLog,
  type AgentStatus,
  createAgentLink,
  createAuthority,
  createEnrolmentToken,
  loadAuthority,
} from "@rebroid/agent-protocol";
import { serveLink } from "@rebroid/agent-protocol/testing";

/** Collects log lines as text. */
export const memoryLog = () => {
  const lines: string[] = [];
  const write = (message: string, fields?: Record<string, unknown>) =>
    void lines.push(`${message} ${JSON.stringify(fields)}`);
  const log: AgentLog = {
    debug: write,
    info: write,
    warn: write,
    error: write,
  };
  return { log, lines };
};

/** The orchestrator's side for one host, on loopback. */
export const startOrchestrator = async (hostId: string) => {
  const { certificate, privateKeyPem } = createAuthority(new Date());
  const authority = loadAuthority(certificate, privateKeyPem);
  let open: { secretHash: string; keyHash: string | null } | null = null;
  let hostKeyHash: string | null = null;
  const directory: AgentDirectory = {
    find: () =>
      Promise.resolve({
        keyHash: hostKeyHash,
        enrolmentKeyHash: open?.keyHash ?? null,
      }),
    claimToken: (secretHash, keyHash) => {
      if (open?.secretHash !== secretHash) return Promise.resolve(null);
      if (open.keyHash && open.keyHash !== keyHash) {
        return Promise.resolve(null);
      }
      open.keyHash = keyHash;
      return Promise.resolve({ hostId });
    },
    promote: (_hostId, keyHash) => {
      hostKeyHash = keyHash;
      open = null;
      return Promise.resolve(true);
    },
  };
  const link = createAgentLink({
    authority,
    directory,
    log: memoryLog().log,
  });
  const heard: AgentStatus[] = [];
  link.accept(hostId, (status) => heard.push(status));
  const served = await serveLink(link);
  return {
    heard,
    port: served.port,
    close: async () => {
      await link.close();
      await served.close();
    },
    token: (address = served.address) => {
      const created = createEnrolmentToken({
        address,
        fingerprint: authority.fingerprint,
      });
      open = { secretHash: created.secretHash, keyHash: null };
      return created.token;
    },
  };
};
