import type { WebSocket } from '@fastify/websocket';
import {
  encodeClientCutText,
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encodeSetPixelFormat,
  encoding,
  type FilterPolicy,
  upstreamSecurityHandshake,
} from '@rebroid/rfb';
import { createFakeRfbServer, defaultPixelFormat } from '@rebroid/rfb/testing';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from '../../../console-sessions/console-close-reasons';
import {
  consolePipeLimits,
  runConsolePipe,
  type ConsoleDirection,
} from './console-pipe';
import { consoleQueueLimits } from '../../../console-sessions/console-queue-limit';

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
    it('speaks to the machine as a shared viewer once security is done and gives the browser the machine’s ServerInit', async () => {
      const pipe = await established({
        password: 'vnc-secret',
        serverOptions: { password: 'vnc-secret', name: 'guest', width: 800 },
      });

      expect(pipe.server.authResults).toEqual(['ok']);
      expect(pipe.server.clientInits).toEqual([true]);
      expect(pipe.serverInit.readUInt16BE(0)).toBe(800);
      expect(pipe.serverInit.subarray(24).toString()).toBe('guest');
      expect(pipe.serverInit.subarray(4, 20)).toEqual(
        Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]),
      );
      expect(pipe.events.established).toBe(1);
    });

    it('forces the shared flag whatever the browser asks for', async () => {
      const pipe = await start();
      await pipe.socket.take(12);
      pipe.socket.receive(Buffer.from('RFB 003.008\n'));
      await pipe.socket.take(2);
      pipe.socket.receive(Buffer.from([1]));
      await pipe.socket.take(4);
      pipe.socket.receive(Buffer.from([0]));
      await pipe.socket.take(24);
      // The browser's ClientInit above said exclusive: only the pipe's own was sent upstream.
      expect(pipe.server.clientInits).toEqual([true]);
    });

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

    it('passes what is not input: pixel format, update requests, continuous updates and fences', async () => {
      const pipe = await established();

      pipe.socket.receive(encodeSetPixelFormat(defaultPixelFormat));
      pipe.socket.receive(
        encodeFramebufferUpdateRequest(true, {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        }),
      );
      pipe.socket.receive(
        encodeEnableContinuousUpdates(true, {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        }),
      );
      pipe.socket.receive(encodeClientFence(1, Buffer.from('ab')));
      await pipe.server.waitForMessage((m) => m.type === 'clientFence');

      expect(types(pipe.server.messages)).toEqual([
        'setPixelFormat',
        'framebufferUpdateRequest',
        'enableContinuousUpdates',
        'clientFence',
      ]);
      expect(pipe.events.input).toBe(0);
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

    it('splits a message across frames', async () => {
      const pipe = await established();
      const request = encodeFramebufferUpdateRequest(false, {
        x: 0,
        y: 0,
        width: 5,
        height: 5,
      });

      pipe.socket.receive(request.subarray(0, 3));
      pipe.socket.receive(request.subarray(3));
      await pipe.server.waitForMessage(
        (message) => message.type === 'framebufferUpdateRequest',
      );

      expect(pipe.server.messages).toHaveLength(1);
    });

    it('reads the policy for every message, so a changed policy takes effect at once', async () => {
      let policy = viewOnly;
      const { server, socket, controller } = await established({
        policy: () => policy,
      });

      socket.receive(encodeKeyEvent(true, 1));
      policy = everything;
      socket.receive(encodeKeyEvent(true, 2));
      socket.receive(encodeClientCutText(Buffer.from('x')));
      await server.waitForMessage((m) => m.type === 'clientCutText');

      expect(
        server.messages.map((m) => (m.type === 'keyEvent' ? m.keysym : m.type)),
      ).toEqual([2, 'clientCutText']);
      controller.abort('closed');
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

      it('drops the viewer’s own releases, and passes input again once control is back', async () => {
        const pipe = await controlled();
        pipe.socket.receive(encodeKeyEvent(true, 0x61));
        await pipe.change(viewOnly);
        const before = pipe.input().length;

        pipe.socket.receive(encodeKeyEvent(false, 0x61));
        await settle();
        expect(pipe.input()).toHaveLength(before);

        await pipe.change(everything);
        pipe.socket.receive(encodeKeyEvent(true, 0x62));
        await settle();
        expect(pipe.input().slice(before)).toEqual([['key', 0x62, true]]);
      });

      it('sends nothing when nothing is held, when control stays, or for input that was dropped', async () => {
        const pipe = await controlled();
        pipe.socket.receive(encodePointerEvent(0, 1, 1));
        await pipe.change({ ...everything, resizeLocked: true });
        await pipe.change(viewOnly);
        pipe.socket.receive(encodeKeyEvent(true, 0x61));
        await pipe.change(viewOnly);

        expect(pipe.input()).toEqual([['pointer', 0, 1, 1]]);
      });

      it('stops listening when the console ends', async () => {
        const pipe = await controlled();
        pipe.controller.abort('closed');
        await pipe.result;
        expect(pipe.policyListeners.size).toBe(0);
      });
    });

    it('counts the bytes it forwards to the machine', async () => {
      const pipe = await established();
      const request = encodeFramebufferUpdateRequest(false, {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      });

      pipe.socket.receive(request);
      pipe.socket.receive(encodeKeyEvent(true, 1));
      await pipe.server.waitForMessage(
        (m) => m.type === 'framebufferUpdateRequest',
      );

      expect(pipe.bytes.to_guest).toBe(request.length);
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
    beforeEach(() =>
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      }),
    );
    afterEach(() => jest.useRealTimers());

    it('closes as upstream_failed shortly after the machine’s connection ends', async () => {
      const pipe = await established();

      pipe.server.close();
      await settle();
      expect(pipe.ended).toBeUndefined();
      await jest.advanceTimersByTimeAsync(consolePipeLimits.upstreamEndGraceMs);

      expect(await pipe.result).toBe('upstream_failed');
    });

    it('lets a stop that arrives within the grace give the reason', async () => {
      const pipe = await established();

      pipe.server.close();
      await settle();
      pipe.controller.abort('machine_stopped');

      expect(await pipe.result).toBe('machine_stopped');
    });

    it('ends with the reason it was aborted with, and with closed for anything else', async () => {
      const first = await established();
      first.controller.abort('revoked');
      expect(await first.result).toBe('revoked');

      const second = await established();
      second.controller.abort(new Error('not a reason'));
      expect(await second.result).toBe('closed');

      const third = await start();
      third.controller.abort('idle');
      expect(await third.result).toBe('idle');
    });
  });

  describe('flow control', () => {
    beforeEach(() =>
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      }),
    );
    afterEach(() => jest.useRealTimers());

    const { minBytes, maxBytes } = consoleQueueLimits;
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

    it('stops reading the machine above the minimum before anything is measured, and resumes at half', async () => {
      const pipe = await established();
      pipe.socket.hold = true;

      await picture(pipe, minBytes / part);
      expect(pipe.upstream.isPaused()).toBe(false);
      await picture(pipe, 1);
      expect(pipe.upstream.isPaused()).toBe(true);

      pipe.socket.flushNext();
      expect(pipe.upstream.isPaused()).toBe(true);
      pipe.socket.flushNext();
      expect(pipe.upstream.isPaused()).toBe(false);
      expect(pipe.ended).toBeUndefined();
    });

    it('lets more wait for a browser that takes it fast, up to 8 MiB', async () => {
      const pipe = await established();
      pipe.socket.hold = true;
      await picture(pipe, 1);
      // 32 KiB in every tenth of a millisecond, for a second.
      for (let ms = 0; ms < 1_000; ms += 1) {
        await jest.advanceTimersByTimeAsync(1);
        for (let taken = 0; taken < 10; taken += 1) {
          sendPart(pipe);
          await new Promise((resolve) => setImmediate(resolve));
          pipe.socket.flushNext();
        }
      }

      await picture(pipe, maxBytes / part - 1);
      expect(pipe.upstream.isPaused()).toBe(false);
      await picture(pipe, 1);
      expect(pipe.upstream.isPaused()).toBe(true);
    }, 30_000);

    it('closes as slow_client after 30 seconds paused without progress', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      await picture(pipe, 3);
      await jest.advanceTimersByTimeAsync(consolePipeLimits.slowClientMs - 1);
      expect(pipe.ended).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);

      expect(await pipe.result).toBe('slow_client');
    });

    it('never closes a browser that stays behind but keeps taking bytes', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      await picture(pipe, 6);
      for (let minute = 0; minute < 10; minute += 1) {
        await jest.advanceTimersByTimeAsync(29_000);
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
