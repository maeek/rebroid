import { type AgentIdentity, runAgent } from '@rebroid/agent-protocol';
import {
  downstreamHandshake,
  encodePixelFormat,
  upstreamSecurityHandshake,
} from '@rebroid/rfb';
import { defaultPixelFormat } from '@rebroid/rfb/testing';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { connect, createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { createSecureContext, TLSSocket } from 'node:tls';
import { createWebSocketStream, WebSocketServer } from 'ws';
import { z } from 'zod';
import { connectionConfirm } from '../../src/virtual-machines/console/rdp/testing/fake-rdp-guest';
import { testCertificate } from '../../src/virtual-machines/console/rdp/testing/test-certificate';
import {
  inputOf,
  pictureAt,
  RepeatCheck,
  startOf,
  type StreamKind,
} from './content';
import { CpuMeter, serveCommands } from './role';

const frameMs = 1_000 / 60;

/** What a source got from its reader. */
class InputCheck extends RepeatCheck {
  bytes = 0;

  override push(chunk: Buffer) {
    this.bytes += chunk.length;
    super.push(chunk);
  }
}

const inputs: InputCheck[] = [];
let bytesPerMs = 0;

/**
 * Sends picture at the bitrate, 60 times a second. Like an encoder, it leaves
 * out what its reader has no room for.
 */
const play = (stream: Duplex, kind: StreamKind) => {
  const source = inputs.length;
  const input = new InputCheck(inputOf[kind]);
  inputs.push(input);
  stream.on('data', (chunk: Buffer) => input.push(chunk));
  stream.on('error', () => undefined);
  const number = Buffer.alloc(4);
  number.writeUInt32BE(source);
  stream.write(number);

  let position = startOf(source);
  let owed = 0;
  let last = performance.now();
  let frames: NodeJS.Timeout | undefined;
  const sendFrame = () => {
    const now = performance.now();
    if (!stream.writableNeedDrain) owed += (now - last) * bytesPerMs;
    last = now;
    if (stream.writableNeedDrain || owed < 1) return;
    const frame = pictureAt(position, Math.floor(owed));
    owed = Math.min(owed - frame.length, 1);
    position += frame.length;
    stream.write(frame);
  };
  // Encoders of different machines do not send at the same moment.
  const phase = setTimeout(() => {
    frames = setInterval(sendFrame, frameMs);
  }, Math.random() * frameMs);
  stream.once('close', () => {
    clearTimeout(phase);
    clearInterval(frames);
  });
};

/** A machine's VNC server, without a password. */
const serveVnc = async (socket: Socket, kind: StreamKind) => {
  await downstreamHandshake(socket);
  const size = Buffer.alloc(4);
  size.writeUInt16BE(1280, 0);
  size.writeUInt16BE(720, 2);
  const noName = Buffer.alloc(4);
  socket.write(
    Buffer.concat([size, encodePixelFormat(defaultPixelFormat), noName]),
  );
  play(socket, kind);
};

const certificate = testCertificate();
const secureContext = createSecureContext({
  key: certificate.key.export({ type: 'pkcs8', format: 'pem' }),
  cert: certificate.cert,
});

/** A guest's RDP server up to the TLS session. What it sends then is not RDP. */
const serveRdp = (socket: Socket) => {
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: rebroid-tcp\r\n\r\n',
  );
  socket.once('data', () => {
    socket.pause();
    socket.write(connectionConfirm());
    const guest = new TLSSocket(socket, { isServer: true, secureContext });
    guest.on('error', () => undefined);
    guest.once('secure', () => play(guest, 'rdp'));
  });
};

/** Listens where the stream relay would, with the machines right behind it. */
const listenAsRelay = async (path: string) => {
  const workspaces = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
  });
  const relay = createHttpServer();
  relay.on('upgrade', (request, socket: Socket, head: Buffer) => {
    socket.on('error', () => undefined);
    if (request.url?.startsWith('/v1/guests/rdp')) serveRdp(socket);
    else {
      workspaces.handleUpgrade(request, socket, head, (workspace) =>
        play(createWebSocketStream(workspace), 'workspace'),
      );
    }
  });
  await once(relay.listen(path), 'listening');
};

const quiet = () => undefined;

const startAgent = (identity: AgentIdentity, vncPath: string) =>
  runAgent({
    identity,
    version: 'v0.0.0-benchmark',
    log: {
      debug: quiet,
      info: quiet,
      warn: console.error,
      error: console.error,
    },
    services: [
      {
        name: 'benchmark',
        operations: {
          'benchmark.openVnc': {
            kind: 'duplex',
            input: z.array(z.unknown()),
            open: async (_args, signal) => {
              const machine = connect(vncPath);
              machine.on('error', () => undefined);
              await upstreamSecurityHandshake(machine, { signal });
              return machine;
            },
          },
        },
        encodeError: (error) => ({ type: 'benchmark', message: String(error) }),
      },
    ],
  });

const cpu = new CpuMeter();

const commands = {
  start: async ({
    kind,
    directory,
    bytesPerSecond,
    agents,
  }: {
    kind: StreamKind;
    directory: string;
    bytesPerSecond: number;
    agents: AgentIdentity[];
  }) => {
    bytesPerMs = bytesPerSecond / 1_000;
    const relayPath = join(directory, 'relay.sock');
    const vncPath = join(directory, 'vnc.sock');
    await listenAsRelay(relayPath);
    const machines = createServer((socket) => {
      socket.on('error', () => undefined);
      void serveVnc(socket, kind).catch(() => socket.destroy());
    });
    await once(machines.listen(vncPath), 'listening');
    for (const identity of agents) startAgent(identity, vncPath);
    return { relayPath, vncPath };
  },
  begin: () => cpu.begin(),
  finish: () => ({
    cpu: cpu.share(),
    inputs: inputs.map(({ bytes, isIntact }) => ({ bytes, isIntact })),
  }),
};

export type Sources = typeof commands;

serveCommands(commands);
