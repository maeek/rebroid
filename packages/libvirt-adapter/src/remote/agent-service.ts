import type { Duplex, Readable } from 'node:stream';
import {
  type AgentService,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  type ServedOperation,
} from '@rebroid/agent-protocol';
import { z } from 'zod';
import { rawErrorDetail } from '../connection/error-mapping';
import type { HostId, HostState } from '../contracts/libvirt-host';
import type { HostSnapshot } from '../contracts/libvirt-inventory.port';
import type { LibvirtHost } from '../libvirt-host';
import { adapterLogger } from '../log';
import {
  libvirtOperations,
  type OperationSpec,
} from '../operations/libvirt-operations';
import {
  hostIdOf,
  type PortMethod,
  portMethodOf,
  wireNameOf,
} from '../operations/port-methods';
import { INVENTORY_FEED, type InventoryFrame } from './inventory-frames';
import { encodeLibvirtError } from './wire-errors';

const logger = adapterLogger('LibvirtAgentService');

/** The arguments of an operation on the agent's own host. */
const inputOf = (
  { args }: OperationSpec,
  hostId: HostId,
): z.ZodType<unknown[]> =>
  z
    .tuple(args as [z.ZodType, ...z.ZodType[]])
    .refine((input: unknown[]) => hostIdOf(input[0]) === hostId);

const serve = (
  spec: OperationSpec,
  method: PortMethod,
  hostId: HostId,
): ServedOperation => {
  const input = inputOf(spec, hostId);
  /** Arguments the caller left out still count, so that the signal lands in its place. */
  const positional = (args: unknown[]) => spec.args.map((_, at) => args[at]);
  switch (spec.kind) {
    case 'duplex':
      return {
        kind: 'duplex',
        input,
        open: async (args, signal) => {
          const opened = await method(...positional(args), signal);
          return (opened as { stream: Duplex }).stream;
        },
      };
    case 'upload':
      return {
        kind: 'upload',
        input,
        receive: (args, body: Readable, signal) =>
          method(...positional(args), body, signal),
      };
    default:
      return {
        kind: spec.kind,
        input,
        run: (args, signal) => method(...positional(args), signal),
      };
  }
};

/** What the feed says about a state. A host that is served has been started, so the other states do not occur. */
const hostFrame = (state: HostState): InventoryFrame | null => {
  switch (state.state) {
    case 'connected':
      return { type: 'host', state: 'connected', info: state.info };
    case 'connecting':
    case 'unreachable':
    case 'unsupported':
      return { type: 'host', state: state.state, reason: state.reason };
    default:
      return null;
  }
};

const snapshotFrames = (snapshot: HostSnapshot): InventoryFrame[] => [
  ...snapshot.machines.map((machine) => ({
    type: 'machine' as const,
    machine,
  })),
  ...snapshot.networks.map((network) => ({
    type: 'network' as const,
    network,
  })),
  ...snapshot.pools.map((pool) => ({ type: 'pool' as const, pool })),
];

/** Whether the reader takes a snapshot of this size: a longer one would end the feed. */
const fitsLimits = (frames: readonly InventoryFrame[]): boolean => {
  let total = 0;
  for (const frame of frames) {
    const bytes = Buffer.byteLength(JSON.stringify(frame));
    total += bytes;
    if (bytes > MAX_LINE_BYTES || total > MAX_MESSAGE_BYTES) return false;
  }
  return true;
};

const feedOf =
  (host: LibvirtHost) =>
  (send: (frame: InventoryFrame) => void, signal: AbortSignal): void => {
    let reading = 0;
    const sendSnapshot = async () => {
      const current = ++reading;
      send({ type: 'resynced' });
      let parts: InventoryFrame[] = [];
      let error: unknown = null;
      try {
        parts = snapshotFrames(
          await host.ports.inventory.readHostSnapshot(host.hostId, signal),
        );
        if (!fitsLimits(parts)) throw new Error('The snapshot is too large.');
      } catch (cause) {
        error = cause;
      }
      // A newer `resynced` was sent meanwhile: these parts would count as its own.
      if (signal.aborted || current !== reading) return;
      if (error) {
        logger.warn(`Reading the snapshot failed: ${rawErrorDetail(error)}`);
      } else {
        parts.forEach(send);
      }
      send({
        type: 'snapshot',
        error: error ? encodeLibvirtError(error) : null,
      });
    };
    const sendState = (state: HostState) => {
      const frame = hostFrame(state);
      if (frame) send(frame);
    };
    const stop = host.subscribe((event) => {
      if (event.type === 'state') {
        sendState(event.state);
        return;
      }
      const { change } = event;
      if (change.kind === 'resynced') {
        void sendSnapshot();
      } else if ('uuid' in change) {
        const { kind, uuid } = change;
        send({ type: 'change', kind, uuid, change: change.change });
      }
    });
    signal.addEventListener('abort', stop, { once: true });
    const state = host.state();
    sendState(state);
    if (state.state === 'connected') void sendSnapshot();
  };

/** What an agent serves for `host`. */
export const libvirtAgentService = (host: LibvirtHost): AgentService => {
  const operations: Record<string, ServedOperation> = {
    [INVENTORY_FEED]: { kind: 'feed', feed: feedOf(host) },
  };
  for (const [port, methods] of Object.entries(libvirtOperations)) {
    for (const [method, spec] of Object.entries(methods)) {
      operations[wireNameOf(port, method)] = serve(
        spec,
        portMethodOf(host.ports, port, method),
        host.hostId,
      );
    }
  }
  return { operations, encodeError: encodeLibvirtError };
};
