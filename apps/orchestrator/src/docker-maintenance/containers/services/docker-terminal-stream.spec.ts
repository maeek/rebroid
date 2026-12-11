import type { WebSocket } from '@fastify/websocket';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import {
  streamDockerTerminal,
  terminalFrameLimit,
} from './docker-terminal-stream';

const outputWindow = 128 * 1024;

function setup() {
  const sent: (string | Buffer)[] = [];
  const socket = Object.assign(new EventEmitter(), {
    send: jest.fn(
      (
        data: string | Buffer,
        options?: unknown,
        callback?: (error?: Error) => void,
      ) => {
        sent.push(data);
        callback?.();
      },
    ),
  });
  const written: Buffer[] = [];
  const stream = new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, callback) {
      written.push(chunk);
      callback();
    },
  });
  const resize = jest.fn().mockResolvedValue(undefined);
  const onInput = jest.fn();
  const controller = new AbortController();
  const done = streamDockerTerminal(
    socket as unknown as WebSocket,
    { stream, resize, close: jest.fn() },
    controller.signal,
    onInput,
  );
  // Observe the outcome without leaving an unhandled rejection.
  const outcome = done.then(
    () => 'completed',
    () => 'failed',
  );
  const output = () =>
    sent.filter((frame): frame is Buffer => Buffer.isBuffer(frame));
  const outputBytes = () =>
    output().reduce((total, frame) => total + frame.length, 0);
  const message = (value: unknown) =>
    socket.emit('message', Buffer.from(JSON.stringify(value)), false);
  return {
    socket,
    sent,
    stream,
    written,
    resize,
    onInput,
    controller,
    outcome,
    output,
    outputBytes,
    message,
  };
}

const flush = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

describe(streamDockerTerminal.name, () => {
  afterEach(() => jest.useRealTimers());

  it('announces readiness and splits output into bounded binary frames', async () => {
    const { sent, stream, output, outcome } = setup();
    stream.push(Buffer.alloc(terminalFrameLimit + 10, 1));
    stream.push(null);

    await expect(outcome).resolves.toBe('completed');
    expect(sent[0]).toBe(JSON.stringify({ type: 'ready' }));
    expect(output().map((frame) => frame.length)).toEqual([
      terminalFrameLimit,
      10,
    ]);
  });

  it('pauses output at the unacknowledged window until the client acknowledges', async () => {
    const { stream, outputBytes, message, outcome } = setup();
    stream.push(Buffer.alloc(outputWindow + terminalFrameLimit, 1));
    await flush();
    expect(outputBytes()).toBe(outputWindow);

    message({ type: 'ack', bytes: terminalFrameLimit });
    await flush();
    expect(outputBytes()).toBe(outputWindow + terminalFrameLimit);

    message({ type: 'ack', bytes: outputWindow });
    stream.push(null);
    await expect(outcome).resolves.toBe('completed');
  });

  it('fails when output stays unacknowledged for 15 seconds', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const { stream, outcome } = setup();
    stream.push(Buffer.from('prompt$ '));
    await flush();

    await jest.advanceTimersByTimeAsync(14_999);
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toBe('failed');
  });

  it('keeps the stall timer cleared once all output is acknowledged', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const { stream, message, outcome } = setup();
    stream.push(Buffer.from('prompt$ '));
    await flush();
    message({ type: 'ack', bytes: 8 });

    await jest.advanceTimersByTimeAsync(60_000);
    stream.push(null);
    await expect(outcome).resolves.toBe('completed');
  });

  it('fails on an acknowledgement for more bytes than were sent', async () => {
    const { stream, message, outcome } = setup();
    stream.push(Buffer.from('abc'));
    await flush();

    message({ type: 'ack', bytes: 4 });
    await expect(outcome).resolves.toBe('failed');
  });

  it('writes binary input to the terminal and reports activity', async () => {
    const { socket, written, onInput, stream, outcome } = setup();
    socket.emit('message', Buffer.from('ls\n'), true);
    await flush();

    expect(Buffer.concat(written).toString()).toBe('ls\n');
    expect(onInput).toHaveBeenCalledTimes(1);
    stream.push(null);
    await expect(outcome).resolves.toBe('completed');
  });

  it('fails on a frame above the frame limit', async () => {
    const { socket, written, onInput, outcome } = setup();
    socket.emit('message', Buffer.alloc(terminalFrameLimit + 1), true);

    await expect(outcome).resolves.toBe('failed');
    expect(written).toEqual([]);
    expect(onInput).not.toHaveBeenCalled();
  });

  it('fails on an empty input frame and on an invalid control message', async () => {
    const empty = setup();
    empty.socket.emit('message', Buffer.alloc(0), true);
    await expect(empty.outcome).resolves.toBe('failed');

    const invalid = setup();
    invalid.message({ type: 'resize', cols: 1, rows: 1 });
    await expect(invalid.outcome).resolves.toBe('failed');
    expect(invalid.resize).not.toHaveBeenCalled();
  });

  it('applies only the latest of queued resize requests', async () => {
    const { resize, message, stream, outcome } = setup();
    let release!: () => void;
    resize.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    message({ type: 'resize', cols: 80, rows: 24 });
    message({ type: 'resize', cols: 100, rows: 30 });
    message({ type: 'resize', cols: 120, rows: 40 });
    release();
    await flush();

    expect(resize.mock.calls).toEqual([
      [80, 24],
      [120, 40],
    ]);
    stream.push(null);
    await expect(outcome).resolves.toBe('completed');
  });

  it('stops when the session is aborted', async () => {
    const { controller, stream, outcome } = setup();
    controller.abort(new Error('closed'));

    await expect(outcome).resolves.toBe('failed');
    expect(stream.destroyed).toBe(true);
  });
});
