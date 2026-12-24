import { ConfigService } from '@nestjs/config';
import {
  type AgentIdentity,
  type AgentSession,
  createAgentLink,
  createAuthority,
  issueAgentCertificate,
  loadAuthority,
  MAX_STREAMS,
  sha256,
} from '@rebroid/agent-protocol';
import { serveLink } from '@rebroid/agent-protocol/testing';
import { type FilterPolicy, upstreamSecurityHandshake } from '@rebroid/rfb';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Duplex } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { type WebSocket, WebSocketServer } from 'ws';
import { websocketMaxPayload } from '../../src/common/websocket-frame-limit';
import {
  closeConsoleSocket,
  type ConsoleCloseReason,
} from '../../src/console-sessions/console-close-reasons';
import { runStreamPipe } from '../../src/container-workspaces/streams/workspace-stream-pipe';
import { StreamRelayService } from '../../src/stream-relay/stream-relay.service';
import { RdCleanPathExchange } from '../../src/virtual-machines/console/rdp/rdcleanpath-exchange';
import { performRdpHandshake } from '../../src/virtual-machines/console/rdp/rdp-handshake';
import { runRdpPipe } from '../../src/virtual-machines/console/rdp/rdp-pipe';
import { runConsolePipe } from '../../src/virtual-machines/console/sessions/console-pipe';
import type { StreamKind } from './content';
import { CpuMeter, serveCommands } from './role';

// This process is the one that is measured. It holds what the orchestrator runs for a stream, and nothing of the load.

const quiet = () => undefined;
const { signal } = new AbortController();

/** The other ends of the streams, on Unix sockets as on a host. */
interface Sources {
  relayPath: string;
  vncPath: string;
}

// ---- agents ----

const sessions: Promise<AgentSession>[] = [];

/** Lets one agent in for every `MAX_STREAMS` streams, the most that one connection carries. */
const openAgentLink = async (streams: number): Promise<AgentIdentity[]> => {
  const made = createAuthority(new Date());
  const authority = loadAuthority(made.certificate, made.privateKeyPem);
  const keys = new Map<string, string>();
  const link = createAgentLink({
    authority,
    log: {
      debug: quiet,
      info: quiet,
      warn: console.error,
      error: console.error,
    },
    directory: {
      find: async (hostId) => ({
        keyHash: keys.get(hostId) ?? null,
        enrolmentKeyHash: null,
      }),
      claimToken: async () => null,
      promote: async () => false,
    },
  });
  const { address } = await serveLink(link);
  return Array.from({ length: Math.ceil(streams / MAX_STREAMS) }, () => {
    const hostId = randomUUID();
    const { publicKey, privateKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    keys.set(hostId, sha256(publicKey.export({ type: 'spki', format: 'der' })));
    sessions.push(
      new Promise((resolve) => {
        link.accept(hostId, (status) => {
          if (status.status === 'connected') resolve(status.session);
        });
      }),
    );
    return {
      certificate: issueAgentCertificate(authority, { hostId, publicKey }),
      ca: authority.certificate,
      privateKey: privateKey
        .export({ type: 'pkcs8', format: 'pem' })
        .toString(),
      address,
      tokenHash: '',
    };
  });
};

const openVncThroughAgent = async (reader: number): Promise<Duplex> => {
  const session = await sessions[Math.floor(reader / MAX_STREAMS)];
  return session.openDuplex('benchmark.openVnc', [], { deadlineMs: 10_000 });
};

// ---- one stream of each kind, put together as its service does ----

const callbacks = { onInput: quiet, onBytes: quiet, onDrained: quiet };

const policy: FilterPolicy = {
  control: true,
  clipboard: true,
  resizeLocked: false,
  clipboardLocked: false,
};

const runVnc = (socket: WebSocket, upstream: Duplex) =>
  runConsolePipe({
    ...callbacks,
    socket,
    upstream,
    policy: () => policy,
    onPolicyChange: () => quiet,
    signal,
    onEstablished: quiet,
  });

const pipes: Readonly<
  Record<
    StreamKind,
    (
      socket: WebSocket,
      sources: Sources,
      relay: StreamRelayService,
      reader: number,
    ) => Promise<ConsoleCloseReason>
  >
> = {
  workspace: async (socket, _sources, relay) => {
    socket.pause();
    return runStreamPipe({
      ...callbacks,
      browser: socket,
      workspace: await relay.openWorkspaceStream('127.0.0.1', 'token'),
      signal,
      onPaused: quiet,
    });
  },
  vnc: async (socket, { vncPath }) => {
    const machine = connect(vncPath);
    machine.on('error', quiet);
    await upstreamSecurityHandshake(machine);
    return runVnc(socket, machine);
  },
  agent: async (socket, _sources, _relay, reader) =>
    runVnc(socket, await openVncThroughAgent(reader)),
  rdp: async (socket, _sources, relay) => {
    const exchange = new RdCleanPathExchange(socket);
    const { guest, answer } = await performRdpHandshake({
      request: exchange.request,
      openGuest: () => relay.openRdp('127.0.0.1'),
      checkCertificate: quiet,
      signal,
    });
    exchange.accept(answer);
    return runRdpPipe({
      ...callbacks,
      socket,
      guest,
      signal,
      onAccepted: async () => true,
    });
  },
};

// ---- the browser's side ----

const ended: { reader: number; reason: string }[] = [];

const serveBrowsers = async (kind: StreamKind, sources: Sources) => {
  const relay = new StreamRelayService(
    new ConfigService({
      app: {
        streamRelay: { socketPath: sources.relayPath, sharedSecret: '-' },
      },
    }),
  );
  const server = createServer();
  const browsers = new WebSocketServer({
    server,
    maxPayload: websocketMaxPayload,
  });
  browsers.on('connection', (socket, request) => {
    const reader = Number(request.url?.slice(1));
    socket.on('error', quiet);
    pipes[kind](socket, sources, relay, reader)
      .catch((error: unknown) => {
        console.error(error);
        return 'upstream_failed' as const;
      })
      .then((reason) => {
        ended.push({ reader, reason });
        closeConsoleSocket(socket, reason);
      });
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return (server.address() as AddressInfo).port;
};

// ---- the figures ----

const cpu = new CpuMeter();
const loopDelay = monitorEventLoopDelay({ resolution: 1 });

/** What is still held after a collection, buffers included, and all the memory the process has. */
const readMemory = async () => {
  if (!globalThis.gc) throw new Error('Run it with --expose-gc.');
  // Buffers that the first one finds are released after it.
  globalThis.gc();
  await delay(50);
  globalThis.gc();
  const { heapUsed, external, rss } = process.memoryUsage();
  return { heldBytes: heapUsed + external, rssBytes: rss };
};
let memoryAtStart = { heldBytes: 0, rssBytes: 0 };

const commands = {
  openAgentLink,
  start: ({ kind, sources }: { kind: StreamKind; sources: Sources }) =>
    serveBrowsers(kind, sources),
  begin: async () => {
    memoryAtStart = await readMemory();
    loopDelay.enable();
    cpu.begin();
  },
  finish: async () => {
    const share = cpu.share();
    loopDelay.disable();
    const inMs = (nanoseconds: number) => nanoseconds / 1e6;
    return {
      cpu: share,
      loopDelayMs: {
        p50: inMs(loopDelay.percentile(50)),
        p99: inMs(loopDelay.percentile(99)),
        max: inMs(loopDelay.max),
      },
      memory: { start: memoryAtStart, end: await readMemory() },
      ended,
    };
  },
};

export type Pipes = typeof commands;

serveCommands(commands);
