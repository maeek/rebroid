import { upstreamHandshake } from '@rebroid/rfb';
import { once } from 'node:events';
import type { Duplex } from 'node:stream';
import { createWebSocketStream, WebSocket } from 'ws';
import { connectionRequest } from '../../src/virtual-machines/console/rdp/testing/fake-rdp-guest';
import {
  clientRequest,
  readAnswer,
} from '../../src/virtual-machines/console/rdp/testing/rdcleanpath-client';
import {
  inputOf,
  PictureCheck,
  type ReaderPace,
  slowShare,
  type StreamKind,
} from './content';
import { CpuMeter, serveCommands } from './role';

const inputEveryMs = 33;
const slowPauseMs = 50;
const openMs = 20_000;

/** The bytes of a stream after what its protocol starts with. */
const pictureOf = async (
  socket: WebSocket,
  kind: StreamKind,
): Promise<Duplex> => {
  await once(socket, 'open');
  switch (kind) {
    case 'workspace':
      return createWebSocketStream(socket);
    case 'vnc':
    case 'agent': {
      const stream = createWebSocketStream(socket);
      stream.on('error', () => undefined);
      await upstreamHandshake(stream, { shared: true });
      return stream;
    }
    case 'rdp':
      return new Promise((resolve, reject) => {
        socket.once('message', (answer: Buffer) => {
          const { error } = readAnswer(answer);
          if (error === null) resolve(createWebSocketStream(socket));
          else reject(new Error(`The RDP handshake failed with ${error}.`));
        });
        socket.send(clientRequest(connectionRequest));
      });
  }
};

class Reader {
  readonly check = new PictureCheck();
  bytes = 0;
  private longestGapMs = 0;
  private lastAt = 0;

  constructor(
    readonly number: number,
    readonly pace: ReaderPace,
  ) {}

  begin() {
    this.bytes = 0;
    this.longestGapMs = 0;
    this.lastAt = performance.now();
  }

  /** The longest time without data, up to now. */
  gapMs() {
    const now = performance.now();
    this.longestGapMs = Math.max(this.longestGapMs, now - this.lastAt);
    this.lastAt = now;
    return this.longestGapMs;
  }

  /** Resolves with the first picture. */
  async open(port: number, kind: StreamKind, bytesPerSecond: number) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/${this.number}`);
    const picture = await pictureOf(socket, kind);
    picture.on('error', () => undefined);
    const startedAt = performance.now();
    let read = 0;
    picture.on('data', (chunk: Buffer) => {
      this.check.push(chunk);
      this.bytes += chunk.length;
      this.gapMs();
      read += chunk.length;
      if (this.pace === 'fast' || this.check.source === null) return;
      if (this.pace === 'stopped') {
        picture.pause();
        return;
      }
      const seconds = (performance.now() - startedAt) / 1_000;
      if (read < seconds * bytesPerSecond * slowShare) return;
      picture.pause();
      setTimeout(() => picture.resume(), slowPauseMs);
    });
    const input = inputOf[kind];
    const typing = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(input, { binary: kind !== 'workspace' });
      }
    }, inputEveryMs);
    picture.once('close', () => clearInterval(typing));
    while (this.check.source === null) await once(picture, 'data');
  }
}

let readers: Reader[] = [];
const cpu = new CpuMeter();

const commands = {
  start: async ({
    port,
    kind,
    bytesPerSecond,
    paces,
  }: {
    port: number;
    kind: StreamKind;
    bytesPerSecond: number;
    paces: ReaderPace[];
  }) => {
    readers = paces.map((pace, number) => new Reader(number, pace));
    const late = setTimeout(() => {
      throw new Error('Some streams did not open.');
    }, openMs);
    await Promise.all(
      readers.map((reader) => reader.open(port, kind, bytesPerSecond)),
    );
    clearTimeout(late);
  },
  begin: () => {
    for (const reader of readers) reader.begin();
    cpu.begin();
  },
  finish: () => ({
    cpu: cpu.share(),
    readers: readers.map((reader) => ({
      number: reader.number,
      pace: reader.pace,
      bytes: reader.bytes,
      longestGapMs: reader.gapMs(),
      source: reader.check.source,
      isIntact: reader.check.isIntact,
    })),
  }),
};

export type Readers = typeof commands;

serveCommands(commands);
