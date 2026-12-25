import {
  AgentLinkError,
  type AgentSession,
  calledOperation,
  claimForHost,
  OperationFailedError,
  type OperationSpec,
} from '@rebroid/agent-protocol';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type { LibvirtPorts } from '../libvirt-host';
import { buildPorts, wireNameOf } from '../operations/port-methods';
import { decodeLibvirtError } from './wire-errors';

const kindsOfLinkErrors: Readonly<
  Record<Exclude<AgentLinkError['kind'], 'unsupported'>, LibvirtErrorKind>
> = {
  'not-connected': 'HostUnavailable',
  lost: 'ConnectionLost',
  timeout: 'Timeout',
  rejected: 'Failed',
  unusable: 'Failed',
};

const adapterErrorOf = (error: unknown, spec: OperationSpec): unknown => {
  if (error instanceof OperationFailedError) {
    return decodeLibvirtError(error.wire);
  }
  if (!(error instanceof AgentLinkError)) return error;
  // The agent does not know the operation.
  if (error.kind === 'unsupported') {
    return new LibvirtAdapterError('Unsupported', undefined, 'agent_outdated');
  }
  const changes = spec.kind === 'change' || spec.kind === 'upload';
  // The change ran, but its answer cannot be read.
  const kind =
    error.kind === 'unusable' && changes
      ? 'ConnectionLost'
      : kindsOfLinkErrors[error.kind];
  return new LibvirtAdapterError(kind);
};

/** The ports of a host behind an agent. `sessionOf` throws while the host is not connected. */
export const remoteLibvirtPorts = (
  hostId: HostId,
  sessionOf: () => AgentSession,
): LibvirtPorts =>
  buildPorts((port, method, spec) =>
    calledOperation({
      name: wireNameOf(port, method),
      spec,
      sessionOf,
      claim: (value) => claimForHost(value, hostId),
      errorOf: adapterErrorOf,
    }),
  );
