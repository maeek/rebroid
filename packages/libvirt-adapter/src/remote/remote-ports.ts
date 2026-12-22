import type { Readable } from 'node:stream';
import {
  AgentLinkError,
  type AgentSession,
  OperationFailedError,
} from '@rebroid/agent-protocol';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { LibvirtPorts } from '../libvirt-host';
import type {
  OperationSpec,
  ValueOperation,
} from '../operations/libvirt-operations';
import {
  buildPorts,
  type PortMethod,
  wireNameOf,
} from '../operations/port-methods';
import { decodeLibvirtError } from './wire-errors';

const kindsOfLinkErrors: Readonly<
  Record<AgentLinkError['kind'], LibvirtErrorKind>
> = {
  'not-connected': 'HostUnavailable',
  lost: 'ConnectionLost',
  timeout: 'Timeout',
  unsupported: 'Unsupported',
  rejected: 'Failed',
  unusable: 'Failed',
};

const adapterErrorOf = (error: unknown, spec: OperationSpec): unknown => {
  if (error instanceof OperationFailedError) {
    return decodeLibvirtError(error.wire);
  }
  if (!(error instanceof AgentLinkError)) return error;
  const changes = spec.kind === 'change' || spec.kind === 'upload';
  // The change ran, but its answer cannot be read.
  const kind =
    error.kind === 'unusable' && changes
      ? 'ConnectionLost'
      : kindsOfLinkErrors[error.kind];
  return new LibvirtAdapterError(kind);
};

/** Sets every `hostId` in a parsed result, whatever the agent wrote there. */
export const claimForHost = (value: unknown, hostId: HostId): void => {
  if (typeof value !== 'object' || value === null) return;
  if ('hostId' in value) value.hostId = hostId;
  for (const part of Object.values(value)) claimForHost(part, hostId);
};

const callValue = async (
  session: AgentSession,
  hostId: HostId,
  name: string,
  spec: ValueOperation,
  args: unknown[],
  signal: AbortSignal | undefined,
): Promise<unknown> => {
  const { result, offsetMs } = await session.call(name, args, {
    deadlineMs: spec.deadlineMs,
    signal,
  });
  const parsed = spec.result.safeParse(result);
  if (!parsed.success) throw new AgentLinkError('unusable');
  claimForHost(parsed.data, hostId);
  if (spec.agentTime && parsed.data) {
    (parsed.data as Record<string, number>)[spec.agentTime] += offsetMs;
  }
  return parsed.data;
};

/** The ports of a host behind an agent. `sessionOf` throws while the host is not connected. */
export const remoteLibvirtPorts = (
  hostId: HostId,
  sessionOf: () => AgentSession,
): LibvirtPorts =>
  buildPorts((port, method, spec): PortMethod => {
    const name = wireNameOf(port, method);
    return async (...parameters) => {
      const args = parameters.slice(0, spec.args.length);
      const rest = parameters.slice(spec.args.length);
      const signal = rest.at(spec.kind === 'upload' ? 1 : 0) as
        AbortSignal | undefined;
      signal?.throwIfAborted();
      const session = sessionOf();
      try {
        switch (spec.kind) {
          case 'duplex': {
            const { deadlineMs } = spec;
            const options = { deadlineMs, signal };
            const stream = await session.openDuplex(name, args, options);
            return { stream, transport: 'agent' };
          }
          case 'upload':
            await session.upload(name, args, rest[0] as Readable, { signal });
            return undefined;
          default:
            return await callValue(session, hostId, name, spec, args, signal);
        }
      } catch (error) {
        signal?.throwIfAborted();
        throw adapterErrorOf(error, spec);
      }
    };
  });
