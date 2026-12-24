import {
  type AgentService,
  servedOperation,
  type ServedOperation,
  type WireError,
} from '@rebroid/agent-protocol';
import { EngineError } from '../contracts/engine-error';
import type { EngineInspect, EnginePorts } from '../contracts/engine-ports';
import { engineOperations } from '../operations/engine-operations';
import {
  hostIdOf,
  type PortMethod,
  portMethodOf,
  wireNameOf,
} from '../operations/port-methods';
import { engineFeed, type EngineFeedOptions } from './engine-feed';
import { ENGINE_FEED } from './engine-frames';
import { encodeEngineError } from './wire-errors';

export interface EngineAgentServiceOptions extends EngineFeedOptions {
  ports: EnginePorts;
}

/**
 * A failure as the link logs it. An `EngineError` may name what was asked for,
 * and its cause quotes the engine, so neither may get into a log.
 */
class EngineOperationError extends Error {
  override name = 'EngineOperationError';

  constructor(readonly wire: WireError) {
    super(`The container engine operation failed: ${wire.kind}.`);
  }
}

const withLoggableErrors =
  (method: PortMethod): PortMethod =>
  async (...parameters) => {
    try {
      return await method(...parameters);
    } catch (error) {
      throw new EngineOperationError(encodeEngineError(error));
    }
  };

/** Hides the values of an environment, which may hold secrets. */
const withoutEnvironment = (inspect: EngineInspect): EngineInspect => {
  const config = inspect.Config as { Env?: string[] | null } | null | undefined;
  if (!config?.Env) return inspect;
  const Env = config.Env.map((entry) => `${entry.split('=', 1)[0]}=(hidden)`);
  return { ...inspect, Config: { ...config, Env } };
};

/** The secrets of what a Rebroid runs on this host do not leave it, whichever Rebroid asks. */
const withoutManagedSecrets = (ports: EnginePorts): EnginePorts => ({
  ...ports,
  containers: {
    ...ports.containers,
    async inspect(ref, signal) {
      const { container, inspect } = await ports.containers.inspect(
        ref,
        signal,
      );
      return {
        container,
        inspect: container.managed ? withoutEnvironment(inspect) : inspect,
      };
    },
  },
});

/** What an agent serves for the container engine of its host. */
export const engineAgentService = (
  options: EngineAgentServiceOptions,
): AgentService => {
  const { hostId } = options;
  const ports = withoutManagedSecrets(options.ports);
  const isOwn = (first: unknown) => hostIdOf(first) === hostId;
  const operations: Record<string, ServedOperation> = {
    [ENGINE_FEED]: { kind: 'feed', feed: engineFeed(options) },
  };
  for (const [port, methods] of Object.entries(engineOperations)) {
    for (const [method, spec] of Object.entries(methods)) {
      operations[wireNameOf(port, method)] = servedOperation(
        spec,
        withLoggableErrors(portMethodOf(ports, port, method)),
        isOwn,
      );
    }
  }
  return {
    name: 'engine',
    operations,
    encodeError: (error) =>
      error instanceof EngineOperationError
        ? error.wire
        : // The link's own: the answer is over the limits of one message.
          encodeEngineError(new EngineError('too-large')),
  };
};
