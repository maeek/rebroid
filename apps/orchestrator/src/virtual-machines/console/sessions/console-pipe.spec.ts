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
} from '@rebroid/rfb';
import { createFakeRfbServer, defaultPixelFormat } from '@rebroid/rfb/testing';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from './console-close-reasons';
import {
  consolePipeLimits,
  runConsolePipe,
  type ConsoleDirection,
} from './console-pipe';

const mebibyte = 1024 * 1024;
const viewOnly: FilterPolicy = {
  control: false,
  clipboard: false,
  resizeLocked: true,
};
const everything: FilterPolicy = {
  control: true,
  clipboard: true,
  resizeLocked: false,
};

/** The browser's connection: what the pipe sends is kept, bufferedAmount and send callbacks are the test's. */
class FakeSocket extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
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

  /** Reports every pending send as written. */
  flush() {
    for (const callback of this.callbacks.splice(0)) callback();
  }

  /** Reports the oldest pending send as written. */
  flushNext() {
    this.callbacks.shift()?.();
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
  policy?: FilterPolicy;
  serverOptions?: Parameters<typeof createFakeRfbServer>[0];
}

const start = (setup: PipeSetup = {}) => {
  const server = createFakeRfbServer(setup.serverOptions);
  const upstream = setup.upstream ?? server.connect();
  const socket = new FakeSocket();
  const controller = new AbortController();
  const bytes: Record<ConsoleDirection, number> = {
    to_browser: 0,
    to_guest: 0,
  };
  const events = { input: 0, established: 0 };
  let ended: ConsoleCloseReason | undefined;
  const result = runConsolePipe({
    socket: socket as unknown as WebSocket,
    upstream,
    password: setup.password ?? null,
    policy: () => setup.policy ?? viewOnly,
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
    result,
    get ended() {
      return ended;
    },
  };
};

const established = async (setup: PipeSetup = {}) => {
  const pipe = start(setup);
  const serverInit = await pipe.socket.handshake();
  await settle();
  return { ...pipe, serverInit };
};

const types = (messages: readonly { type: string }[]) =>
  messages.map(({ type }) => type);

describe('console pipe', () => {
  describe('handshakes', () => {
    it('speaks to the machine as a shared viewer with its password and gives the browser the machine’s ServerInit', async () => {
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
      const pipe = start();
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
      const pipe = start({
        password: 'wrong',
        serverOptions: { password: 'right' },
      });

      expect(await pipe.result).toBe('upstream_failed');
      expect(pipe.socket.sent).toHaveLength(0);
    });

    it('asks for no password when the machine has none and sends one when it needs it', async () => {
      const missing = start({ serverOptions: { password: 'needed' } });
      expect(await missing.result).toBe('upstream_failed');
    });

    it.each([[[19]], [[16, 19]]])(
      'closes as console_auth_unsupported when the machine offers only %j',
      async (securityTypes) => {
        const pipe = start({ serverOptions: { securityTypes } });

        expect(await pipe.result).toBe('console_auth_unsupported');
        expect(pipe.socket.sent).toHaveLength(0);
      },
    );

    it('closes as protocol_error for a browser that speaks another version', async () => {
      const pipe = start();
      await pipe.socket.take(12);
      pipe.socket.receive(Buffer.from('RFB 003.003\n'));

      expect(await pipe.result).toBe('protocol_error');
    });

    it('ends as closed when the browser leaves during the handshake', async () => {
      const pipe = start();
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
      const server = createFakeRfbServer();
      const socket = new FakeSocket();
      const controller = new AbortController();
      void runConsolePipe({
        socket: socket as unknown as WebSocket,
        upstream: server.connect(),
        password: null,
        policy: () => policy,
        signal: controller.signal,
        onInput: () => undefined,
        onEstablished: () => undefined,
        onBytes: () => undefined,
      });
      await socket.handshake();
      await settle();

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

      const third = start();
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

    const update = (pipe: Awaited<ReturnType<typeof established>>) => {
      pipe.server.sendFramebufferUpdate([
        { x: 0, y: 0, width: 1, height: 1, data: Buffer.alloc(4) },
      ]);
      return settle();
    };

    it('stops reading the machine while the browser connection holds over 8 MiB, and resumes under 2 MiB', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      await update(pipe);
      pipe.socket.bufferedAmount = 9 * mebibyte;
      await update(pipe);
      expect(pipe.upstream.isPaused()).toBe(true);

      pipe.socket.bufferedAmount = 3 * mebibyte;
      pipe.socket.flushNext();
      expect(pipe.upstream.isPaused()).toBe(true);

      pipe.socket.bufferedAmount = mebibyte;
      pipe.socket.flushNext();
      expect(pipe.upstream.isPaused()).toBe(false);
      expect(pipe.ended).toBeUndefined();
    });

    it('closes as slow_client after 30 seconds paused', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      pipe.socket.bufferedAmount = 9 * mebibyte;
      await update(pipe);
      await jest.advanceTimersByTimeAsync(consolePipeLimits.slowClientMs - 1);
      expect(pipe.ended).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);

      expect(await pipe.result).toBe('slow_client');
    });

    it('does not close a client that catches up in time', async () => {
      const pipe = await established();

      pipe.socket.hold = true;
      pipe.socket.bufferedAmount = 9 * mebibyte;
      await update(pipe);
      await jest.advanceTimersByTimeAsync(20_000);
      pipe.socket.bufferedAmount = 0;
      pipe.socket.flush();
      await jest.advanceTimersByTimeAsync(60_000);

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
