import {
  AgentLinkError,
  type AgentSession,
  calledOperation,
  OperationFailedError,
  type OperationSpec,
} from '@rebroid/agent-protocol';
import type { Duplex } from 'node:stream';
import { EngineError, type EngineErrorKind } from '../contracts/engine-error';
import type { EnginePorts } from '../contracts/engine-ports';
import { engineOperations } from '../operations/engine-operations';
import { buildPorts, wireNameOf } from '../operations/port-methods';
import { logDuplex } from '../platform/container-log';
import { decodeEngineError } from './wire-errors';

const kindsOfLinkErrors: Readonly<
  Record<AgentLinkError['kind'], EngineErrorKind>
> = {
  'not-connected': 'unavailable',
  lost: 'connection-lost',
  timeout: 'timeout',
  unsupported: 'unsupported',
  rejected: 'failed',
  unusable: 'failed',
};

const engineErrorOf = (error: unknown, spec: OperationSpec): EngineError => {
  if (error instanceof OperationFailedError)
    return decodeEngineError(error.wire);
  // Anything else comes from reading an answer.
  const problem = error instanceof AgentLinkError ? error.kind : 'unusable';
  // The change ran, but its answer cannot be read.
  const kind =
    problem === 'unusable' && spec.kind === 'change'
      ? 'connection-lost'
      : kindsOfLinkErrors[problem];
  return new EngineError(kind, undefined, { cause: error });
};

/** Ends a stream with the caller's signal, and throws when that is over already. */
const endWith = (stream: Duplex, signal: AbortSignal | undefined): void => {
  if (!signal) return;
  if (signal.aborted) {
    stream.destroy();
    throw signal.reason;
  }
  const end = () => stream.destroy(signal.reason as Error);
  signal.addEventListener('abort', end, { once: true });
  stream.once('close', () => signal.removeEventListener('abort', end));
};

export interface RemoteEnginePortsOptions {
  /** Throws while the engine is not connected. */
  sessionOf(): AgentSession;
  /** Told before and after every change, also one that failed. */
  onOwnChange(): void;
}

/** The ports of an engine behind an agent. Nothing is sent twice. */
export const remoteEnginePorts = ({
  sessionOf,
  onOwnChange,
}: RemoteEnginePortsOptions): EnginePorts => {
  const ports = buildPorts((port, method, spec) => {
    const call = calledOperation({
      name: wireNameOf(port, method),
      spec,
      sessionOf,
      // No answer names its host: the schemas drop a `hostId`. In labels and
      // inspect output it would be the engine's own word.
      claim: () => undefined,
      errorOf: engineErrorOf,
    });
    if (spec.kind !== 'change') return call;
    return async (...parameters) => {
      onOwnChange();
      try {
        return await call(...parameters);
      } finally {
        onOwnChange();
      }
    };
  });
  return {
    ...ports,
    containers: {
      ...ports.containers,
      // The link's stream outlives the caller's signal and has errors of its own.
      async openLogs(ref, request, signal) {
        const opened = await ports.containers.openLogs(ref, request, signal);
        const stream = logDuplex(opened.stream, (error) =>
          engineErrorOf(error, engineOperations.containers.openLogs),
        );
        endWith(stream, signal);
        return { ...opened, stream };
      },
      async openShell(ref, request, signal) {
        const opened = await ports.containers.openShell(ref, request, signal);
        // The reader attaches later, and an error before that must not throw.
        opened.stream.on('error', () => undefined);
        endWith(opened.stream, signal);
        return opened;
      },
    },
  };
};
