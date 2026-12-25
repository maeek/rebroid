import { type Duplex, duplexPair } from 'node:stream';
import { consoleQueueLimits } from '../console-queue-limit';
import { consolePipeLimits } from '../vnc/console-pipe';
import { runRdpPipe, slowGuestMs } from './rdp-pipe';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';

const settle = async (turns = 20) => {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('runRdpPipe', () => {
  /** A pipe between a fake browser and the near end of a guest's stream. */
  const start = (
    onAccepted: () => Promise<boolean> = () => Promise.resolve(true),
  ) => {
    const socket = new FakeBrowserSocket();
    const [guest, far] = duplexPair() as [Duplex, Duplex];
    far.on('error', () => undefined);
    const controller = new AbortController();
    const calls = { input: 0, drained: 0, to_guest: 0, to_browser: 0 };
    let reason: string | undefined;
    const ended = runRdpPipe({
      socket: socket.webSocket,
      guest,
      onAccepted,
      signal: controller.signal,
      onInput: () => {
        calls.input += 1;
      },
      onBytes: (direction, bytes) => {
        calls[direction] += bytes;
      },
      onDrained: () => {
        calls.drained += 1;
      },
    }).then((value) => {
      reason = value;
      return value;
    });
    return {
      socket,
      guest,
      far,
      controller,
      calls,
      ended,
      reason: () => reason,
    };
  };

  /** Everything the guest got. */
  const collect = (far: Duplex) => {
    const chunks: Buffer[] = [];
    far.on('data', (chunk: Buffer) => chunks.push(chunk));
    return () => Buffer.concat(chunks).toString();
  };

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });

  afterEach(() => jest.useRealTimers());

  it('copies bytes both ways and counts them', async () => {
    const { socket, far, calls } = start();
    const received = collect(far);

    socket.receive('from the browser');
    far.write('from the guest');
    await settle();

    expect(received()).toBe('from the browser');
    expect(socket.sentBytes.toString()).toBe('from the guest');
    expect(calls).toMatchObject({ input: 1, to_guest: 16, to_browser: 14 });
  });

  it('holds the browser’s first bytes until its certificate is remembered, and keeps their order', async () => {
    let accept!: (value: boolean) => void;
    const onAccepted = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          accept = resolve;
        }),
    );
    const { socket, far } = start(onAccepted);
    const received = collect(far);
    await settle();
    expect(onAccepted).not.toHaveBeenCalled();

    socket.receive('one ');
    socket.receive('two ');
    await settle();
    expect(received()).toBe('');

    accept(true);
    await settle();
    socket.receive('three');
    await settle();

    expect(received()).toBe('one two three');
    expect(onAccepted).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'is not the trusted one',
      () => Promise.resolve(false),
      'identity_changed',
    ],
    [
      'cannot be stored',
      () => Promise.reject(new Error('disk full')),
      'upstream_failed',
    ],
  ])(
    'ends before the guest got a byte when the certificate %s',
    async (_label, onAccepted, reason) => {
      const { socket, far, ended, guest } = start(onAccepted);
      const received = collect(far);

      socket.receive('credentials');

      await expect(ended).resolves.toBe(reason);
      await settle();
      expect(received()).toBe('');
      expect(guest.destroyed).toBe(true);
    },
  );

  it('pauses the browser while the guest is slow, and goes on when it is not', async () => {
    const { socket, far, calls, reason } = start();
    socket.receive('first');
    await settle();

    socket.receive(Buffer.alloc(256 * 1024));
    socket.receive('held back');
    expect(socket.isPaused).toBe(true);
    expect(calls.to_guest).toBe(5 + 256 * 1024);

    const drained = calls.drained;
    far.resume();
    await settle();
    await jest.advanceTimersByTimeAsync(slowGuestMs * 2);

    expect(socket.isPaused).toBe(false);
    expect(calls.to_guest).toBe(5 + 256 * 1024 + 9);
    expect(calls.drained).toBeGreaterThan(drained);
    expect(reason()).toBeUndefined();
  });

  it('ends when the guest takes nothing for too long', async () => {
    const { socket, ended } = start();
    socket.receive('first');
    await settle();
    socket.receive(Buffer.alloc(256 * 1024));

    await jest.advanceTimersByTimeAsync(slowGuestMs);

    await expect(ended).resolves.toBe('upstream_failed');
    // Otherwise nobody would see the browser close its end.
    expect(socket.isPaused).toBe(false);
  });

  it('pauses the guest at the queue limit of a slow browser, and goes on when half is taken', async () => {
    const { socket, guest, far, reason } = start();
    socket.holdsSends = true;
    far.write(Buffer.alloc(consoleQueueLimits.minBytes + 1));
    await settle();
    expect(guest.isPaused()).toBe(true);

    socket.flush();
    await settle();
    expect(guest.isPaused()).toBe(false);

    await jest.advanceTimersByTimeAsync(consolePipeLimits.slowClientMs);
    expect(reason()).toBeUndefined();
  });

  it('ends with slow_client when the browser takes nothing for too long', async () => {
    const { socket, far, ended } = start();
    socket.holdsSends = true;
    far.write(Buffer.alloc(consoleQueueLimits.minBytes + 1));
    await settle();

    await jest.advanceTimersByTimeAsync(consolePipeLimits.slowClientMs);

    await expect(ended).resolves.toBe('slow_client');
  });

  it('gives a machine that stops a moment to say so before it ends with upstream_failed', async () => {
    const silent = start();
    silent.far.end();
    await settle();
    expect(silent.reason()).toBeUndefined();
    await jest.advanceTimersByTimeAsync(consolePipeLimits.upstreamEndGraceMs);
    await expect(silent.ended).resolves.toBe('upstream_failed');

    const stopped = start();
    stopped.far.end();
    await settle();
    stopped.controller.abort('machine_stopped');
    await expect(stopped.ended).resolves.toBe('machine_stopped');
  });

  it('ends for a guest that was gone before it started', async () => {
    const socket = new FakeBrowserSocket();
    const [guest] = duplexPair() as [Duplex, Duplex];
    guest.destroy();
    await settle();
    const ended = runRdpPipe({
      socket: socket.webSocket,
      guest,
      onAccepted: () => Promise.resolve(true),
      signal: new AbortController().signal,
      onInput: () => undefined,
      onBytes: () => undefined,
      onDrained: () => undefined,
    });

    await jest.advanceTimersByTimeAsync(consolePipeLimits.upstreamEndGraceMs);

    await expect(ended).resolves.toBe('upstream_failed');
  });

  it.each<[string, (socket: FakeBrowserSocket) => void]>([
    ['closed', (socket) => socket.close()],
    ['protocol_error', (socket) => socket.receive('text', false)],
  ])('ends with %s, and lets go of the guest', async (reason, act) => {
    const { socket, ended, guest } = start();

    act(socket);

    await expect(ended).resolves.toBe(reason);
    expect(guest.destroyed).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('ends with the reason of its signal', async () => {
    const { controller, ended, guest } = start();

    controller.abort('workflow');

    await expect(ended).resolves.toBe('workflow');
    expect(guest.destroyed).toBe(true);
  });
});
