import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { WebSocket } from '@fastify/websocket';
import {
  encodeClientCutText,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encoding,
  type FilterPolicy,
  upstreamSecurityHandshake,
} from '@rebroid/rfb';
import { createFakeRfbServer } from '@rebroid/rfb/testing';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from '../console-close-reasons';
import {
  consolePipeLimits,
  runConsolePipe,
  type ConsoleDirection,
} from './console-pipe';

const viewOnly: FilterPolicy = {
  control: false,
  clipboard: false,
  resizeLocked: true,
  clipboardLocked: false,
};
const everything: FilterPolicy = {
  control: true,
  clipboard: true,
  resizeLocked: false,
  clipboardLocked: false,
};

/** The browser's connection: what the pipe sends is kept, and the send callbacks are the test's. */
class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly sent: Buffer[] = [];
  readonly callbacks: ((error?: Error) => void)[] = [];
  /** Keeps send callbacks until `flush`, like a browser that is not reading. */
  hold = false;

  send(data: Buffer, _options: unknown, callback?: (error?: Error) => void) {
    this.sent.push(Buffer.from(data));
    if (!callback) return;
    if (this.hold) this.callbacks.push(callback);
    else queueMicrotask(() => callback());
  }

  close() {
    this.readyState = 3;
    this.emit('close');
  }

  receive(bytes: Uint8Array) {
    this.emit('message', Buffer.from(bytes), true);
  }

  /** Reports the oldest pending send as written. */
  flushNext() {
    const callback = this.callbacks.shift();
    if (!callback) throw new Error('Nothing is being sent.');
    callback();
  }

  get sentBytes() {
    return Buffer.concat(this.sent);
  }

  async take(length: number): Promise<Buffer> {
    for (let turn = 0; turn < 200; turn += 1) {
      if (this.consumed + length <= this.sentBytes.length) break;
      await new Promise((resolve) => setImmediate(resolve));
    }
    const all = this.sentBytes;
    if (this.consumed + length > all.length) {
      throw new Error(`Only ${all.length - this.consumed} bytes were sent.`);
    }
    const bytes = all.subarray(this.consumed, this.consumed + length);
    this.consumed += length;
    return bytes;
  }

  private consumed = 0;

  /** Plays the browser's handshake and returns the ServerInit bytes. */
  async handshake(): Promise<Buffer> {
    await this.take(12);
    this.receive(Buffer.from('RFB 003.008\n'));
    await this.take(2);
    this.receive(Buffer.from([1]));
    await this.take(4);
    this.receive(Buffer.from([0]));
    const header = await this.take(24);
    const name = await this.take(header.readUInt32BE(20));
    return Buffer.concat([header, name]);
  }
}

const settle = async (turns = 10) => {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

interface PipeSetup {
  password?: string | null;
  upstream?: Duplex;
  policy?: FilterPolicy | (() => FilterPolicy);
  serverOptions?: Parameters<typeof createFakeRfbServer>[0];
}

/** As `openVnc` hands the machine's stream out: past the security phase. */
const start = async (setup: PipeSetup = {}) => {
  const server = createFakeRfbServer(setup.serverOptions);
  const upstream = setup.upstream ?? server.connect();
  if (!setup.upstream) {
    await upstreamSecurityHandshake(upstream, {
      ...(setup.password ? { password: setup.password } : {}),
    });
  }
  const socket = new FakeSocket();
  const controller = new AbortController();
  const bytes: Record<ConsoleDirection, number> = {
    to_browser: 0,
    to_guest: 0,
  };
  const events = { input: 0, established: 0, drained: 0 };
  const policyListeners = new Set<() => void>();
  let ended: ConsoleCloseReason | undefined;
  const result = runConsolePipe({
    socket: socket as unknown as WebSocket,
    upstream,
    policy: () =>
      typeof setup.policy === 'function'
        ? setup.policy()
        : (setup.policy ?? viewOnly),
    onPolicyChange: (listener) => {
      policyListeners.add(listener);
      return () => policyListeners.delete(listener);
    },
    signal: controller.signal,
    onInput: () => {
      events.input += 1;
    },
    onEstablished: () => {
      events.established += 1;
    },
    onBytes: (direction, count) => {
      bytes[direction] += count;
    },
    onDrained: () => {
      events.drained += 1;
    },
  }).then((reason) => {
    ended = reason;
    return reason;
  });
  return {
    server,
    upstream,
    socket,
    controller,
    bytes,
    events,
    policyListeners,
    result,
    get ended() {
      return ended;
    },
  };
};

const established = async (setup: PipeSetup = {}) => {
  const pipe = await start(setup);
  const serverInit = await pipe.socket.handshake();
  await settle();
  return { ...pipe, serverInit };
};

const types = (messages: readonly { type: string }[]) =>
  messages.map(({ type }) => type);

describe('console pipe', () => {
  describe('handshakes', () => {
    it('does no browser handshake before the machine’s is done', async () => {
      const upstream = new Duplex({
        read() {},
        write: (_c, _e, done) => done(),
      });
      const pipe = await start({ upstream });
      await settle();

      expect(pipe.socket.sent).toHaveLength(0);
      upstream.push(null);
      expect(await pipe.result).toBe('upstream_failed');
      expect(pipe.socket.sent).toHaveLength(0);
    });

    it('closes as protocol_error for a browser that speaks another version', async () => {
      const pipe = await start();
      await pipe.socket.take(12);
      pipe.socket.receive(Buffer.from('RFB 003.003\n'));

      expect(await pipe.result).toBe('protocol_error');
    });

    it('ends as closed when the browser leaves during the handshake', async () => {
      const pipe = await start();
      await pipe.socket.take(12);
      pipe.socket.close();

      expect(await pipe.result).toBe('closed');
    });
  });

  describe('machine to browser', () => {
    it('passes the machine’s bytes through untouched and counts them', async () => {
      const pipe = await established();
      const before = pipe.socket.sentBytes.length;

      pipe.server.sendFramebufferUpdate([
        { x: 0, y: 0, width: 2, height: 1, data: Buffer.alloc(8, 7) },
      ]);
      pipe.server.sendServerCutText('guest clipboard');
      await settle();

      const received = pipe.socket.sentBytes.subarray(before);
      expect(received.subarray(0, 4)).toEqual(Buffer.from([0, 0, 0, 1]));
      expect(received.subarray(16, 24)).toEqual(Buffer.alloc(8, 7));
      expect(received.toString('latin1')).toContain('guest clipboard');
      expect(pipe.bytes.to_browser).toBe(received.length);
    });
  });

  describe('browser to machine', () => {
    const everyInput = () => [
      encodeKeyEvent(true, 0x61),
      encodePointerEvent(1, 10, 10),
      encodeClientCutText(Buffer.from('paste')),
      encodeClientCutText(Buffer.alloc(16), true),
      encodeSetDesktopSize(1024, 768, [
        { id: 0, x: 0, y: 0, width: 1024, height: 768, flags: 0 },
      ]),
      encodeQemuExtendedKeyEvent(true, 0x61, 30),
      encodeQemuAudio(0),
    ];

    it('drops every input type and keeps the connection', async () => {
      const pipe = await established();

      for (const message of everyInput()) pipe.socket.receive(message);
      pipe.socket.receive(
        encodeFramebufferUpdateRequest(false, {
          x: 0,
          y: 0,
          width: 640,
          height: 480,
        }),
      );
      await pipe.server.waitForMessage(
        (message) => message.type === 'framebufferUpdateRequest',
      );

      expect(types(pipe.server.messages)).toEqual(['framebufferUpdateRequest']);
      expect(pipe.events.input).toBe(5);
      expect(pipe.ended).toBeUndefined();
    });

    it('removes the clipboard, audio and XVP pseudo-encodings and keeps the rest', async () => {
      const pipe = await established();

      pipe.socket.receive(
        encodeSetEncodings([
          encoding.raw,
          encoding.extendedClipboard,
          encoding.qemuAudio,
          encoding.xvp,
          encoding.qemuExtendedKeyEvent,
          encoding.extendedDesktopSize,
        ]),
      );
      await pipe.server.waitForMessage((m) => m.type === 'setEncodings');

      expect(pipe.server.encodings).toEqual([
        encoding.raw,
        encoding.qemuExtendedKeyEvent,
        encoding.extendedDesktopSize,
      ]);
    });

    describe('when control goes away', () => {
      const controlled = async () => {
        let policy = everything;
        const pipe = await established({ policy: () => policy });
        return {
          ...pipe,
          change: async (next: FilterPolicy) => {
            policy = next;
            for (const listener of pipe.policyListeners) listener();
            await settle();
          },
          /** Everything the machine received as input, without what a test does not name. */
          input: () =>
            pipe.server.messages.map((message) => {
              switch (message.type) {
                case 'keyEvent':
                  return ['key', message.keysym, message.down];
                case 'qemuExtendedKeyEvent':
                  return ['code', message.keycode, message.down];
                case 'pointerEvent':
                  return ['pointer', message.buttons, message.x, message.y];
                default:
                  return [message.type];
              }
            }),
        };
      };

      it('releases the keys and buttons the viewer holds, once', async () => {
        const pipe = await controlled();
        pipe.socket.receive(encodeKeyEvent(true, 0xffe3));
        pipe.socket.receive(encodeQemuExtendedKeyEvent(true, 0x61, 30));
        pipe.socket.receive(encodeKeyEvent(true, 0x62));
        pipe.socket.receive(encodeKeyEvent(false, 0x62));
        pipe.socket.receive(encodePointerEvent(1, 7, 9));
        await settle();
        const before = pipe.input().length;
        const sent = pipe.bytes.to_guest;

        await pipe.change(viewOnly);
        await pipe.change(viewOnly);

        expect(pipe.input().slice(before)).toEqual([
          ['code', 30, false],
          ['key', 0xffe3, false],
          ['pointer', 0, 7, 9],
        ]);
        expect(pipe.bytes.to_guest).toBe(sent + 12 + 8 + 6);
      });

      it('stops listening when the console ends', async () => {
        const pipe = await controlled();
        pipe.controller.abort('closed');
        await pipe.result;
        expect(pipe.policyListeners.size).toBe(0);
      });
    });
  });

  describe('protocol errors', () => {
    it.each([
      ['an unknown message type', Buffer.from([99, 0, 0, 0])],
      [
        'clipboard text over its limit',
        encodeClientCutText(Buffer.alloc(300 * 1024)).subarray(0, 8),
      ],
      [
        'more than 64 encodings',
        Buffer.from([2, 0, 0, 65, 0, 0, 0, 0, 0, 0, 0, 0]),
      ],
      ['an unknown QEMU submessage', Buffer.from([255, 9, 0, 0])],
    ])('closes as protocol_error for %s', async (_name, bytes) => {
      const pipe = await established();

      pipe.socket.receive(bytes);

      expect(await pipe.result).toBe('protocol_error');
      expect(pipe.server.messages).toHaveLength(0);
    });

    it('closes as protocol_error for a text frame', async () => {
      const pipe = await established();

      pipe.socket.emit('message', Buffer.from('hello'), false);

      expect(await pipe.result).toBe('protocol_error');
    });
  });

  describe('the machine going away', () => {
    beforeEach(() => vi.useFakeTimers());

    it('closes as upstream_failed shortly after the machine’s connection ends', async () => {
      const pipe = await established();

      pipe.server.close();
      await settle();
      expect(pipe.ended).toBeUndefined();
      await vi.advanceTimersByTimeAsync(consolePipeLimits.upstreamEndGraceMs);

      expect(await pipe.result).toBe('upstream_failed');
    });
  });

  describe('flow control', () => {
    beforeEach(() => vi.useFakeTimers());

    const part = 32 * 1024;

    /** The machine sends one update of 32 KiB. */
    const sendPart = (pipe: Awaited<ReturnType<typeof established>>) =>
      pipe.server.sendFramebufferUpdate([
        {
          x: 0,
          y: 0,
          width: (part - 16) / 4,
          height: 1,
          data: Buffer.alloc(part - 16),
        },
      ]);
    const picture = async (
      pipe: Awaited<ReturnType<typeof established>>,
      parts: number,
    ) => {
      for (let sent = 0; sent < parts; sent += 1) sendPart(pipe);
      await settle();
    };

    it('hands the browser connection 64 KiB at a time and keeps the order', async () => {
      const pipe = await established();
      const before = pipe.socket.sent.length;
      pipe.socket.hold = true;

      await picture(pipe, 2);
      pipe.server.sendServerCutText('last');
      await settle();
      expect(pipe.socket.sent).toHaveLength(before + 2);

      pipe.socket.flushNext();
      expect(pipe.socket.sent).toHaveLength(before + 3);
      expect(pipe.socket.sent.at(-1)?.toString('latin1')).toContain('last');
      expect(pipe.events.drained).toBe(1);
    });

    it('closes as slow_client after 30 seconds paused without progress', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      await picture(pipe, 3);
      await vi.advanceTimersByTimeAsync(consolePipeLimits.slowClientMs - 1);
      expect(pipe.ended).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(await pipe.result).toBe('slow_client');
    });

    it('never closes a browser that stays behind but keeps taking bytes', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      await picture(pipe, 6);
      for (let minute = 0; minute < 10; minute += 1) {
        await vi.advanceTimersByTimeAsync(29_000);
        pipe.socket.flushNext();
        await picture(pipe, 1);
        expect(pipe.upstream.isPaused()).toBe(true);
      }

      expect(pipe.ended).toBeUndefined();
    });

    it('closes when the browser’s input piles up unwritten past 1 MiB', async () => {
      const server = createFakeRfbServer();
      const inner = server.connect();
      let stalled = false;
      const held: (() => void)[] = [];
      const upstream = new Duplex({
        read() {
          // Pushed from the inner stream below.
        },
        write(chunk: Buffer, _encoding, callback) {
          if (stalled) held.push(() => inner.write(chunk, callback));
          else inner.write(chunk, callback);
        },
        destroy(error, callback) {
          inner.destroy();
          callback(error);
        },
      });
      inner.on('data', (chunk: Buffer) => upstream.push(chunk));
      await upstreamSecurityHandshake(upstream);
      const pipe = await established({ upstream });
      const request = encodeFramebufferUpdateRequest(false, {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      });
      const frame = Buffer.concat(Array(52_000).fill(request) as Buffer[]);

      stalled = true;
      pipe.socket.receive(frame);
      pipe.socket.receive(frame);
      pipe.socket.receive(frame);

      expect(await pipe.result).toBe('upstream_failed');
      expect(held.length).toBeGreaterThan(0);
    });
  });
});
