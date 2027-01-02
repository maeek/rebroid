import {
  EngineError,
  unknownShellUser,
} from '@rebroid/engine-adapter/contracts';
import { randomUUID } from 'node:crypto';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type { DockerContainerTerminal } from '../../../docker/contracts/docker-container-terminal.port';
import type { DockerHostsPort } from '../../../docker/contracts/docker-hosts.port';

/** A WebSocket takes 123 bytes as the reason that it closes for. */
const maxReasonBytes = 120;

export interface TerminalAdmission {
  kind: 'device' | 'ordinary';
  /** The device of an Android runtime. */
  applicationId: string | null;
  /** Why there is no terminal, as the browser shows it. */
  refusal: string | null;
}

/** A container that somebody asks a terminal of, wherever it runs. */
export interface TerminalContainer {
  find(signal: AbortSignal): Promise<TerminalAdmission & { name?: string }>;
  open(
    kind: TerminalAdmission['kind'],
    signal: AbortSignal,
  ): Promise<DockerContainerTerminal>;
}

/**
 * A container of an agent's host. The agent decides once more when the shell
 * opens: it opens none in its own container or in one that a Rebroid manages.
 */
export const agentContainer = (
  hosts: DockerHostsPort,
  target: {
    hostId: string;
    containerId: string;
    startedAt: string;
    user?: string;
  },
): TerminalContainer => {
  const { hostId, containerId, startedAt, user } = target;
  const ref = { hostId, id: containerId };
  const containers = () => hosts.remote(hostId).ports.containers;
  return {
    find: async (signal) => {
      const found = await containers().summary(ref, signal);
      const { id, names, state, managed } = found.container;
      const isCurrent =
        id === containerId &&
        state === 'running' &&
        found.startedAt === startedAt;
      let refusal: string | null = null;
      if (managed)
        refusal = 'A Rebroid manages this container, so it has no terminal.';
      else if (!isCurrent)
        refusal = 'This container is no longer running as it was.';
      return { name: names[0], kind: 'ordinary', applicationId: null, refusal };
    },
    open: async (_kind, signal) => {
      const ports = containers();
      const shellId = randomUUID();
      const { stream } = await ports.openShell(
        ref,
        { shellId, startedAt, user: user ?? null },
        signal,
      );
      return {
        stream,
        resize: (cols, rows) => ports.resizeShell(ref, shellId, { cols, rows }),
        close: async () => {
          stream.destroy();
          return (await ports.closeShell(ref, shellId)).exitCode;
        },
      };
    },
  };
};

const reasonOf = (message: string) => {
  let reason = message;
  while (Buffer.byteLength(reason) > maxReasonBytes)
    reason = reason.slice(0, -1);
  return reason;
};

/** Why an agent opened no shell, when it said so or is not there. Null for any other failure. */
export const agentRefusalOf = (
  error: unknown,
): { reason: 'unavailable' | 'user'; message: string } | null => {
  const isRefusal =
    error instanceof RequestRejectedError ||
    (error instanceof EngineError &&
      [
        'conflict',
        'not-found',
        'refused',
        'unavailable',
        'unsupported',
      ].includes(error.kind));
  if (!isRefusal) return null;
  return {
    reason: error.message === unknownShellUser ? 'user' : 'unavailable',
    message: reasonOf(error.message),
  };
};
