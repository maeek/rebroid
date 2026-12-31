import { describe, it, expect, vi } from 'vitest';
import type { WebSocket } from '@fastify/websocket';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import {
  streamTerminal,
  terminalFrameLimit,
  type TerminalStreamOptions,
} from './terminal-stream';

const outputWindow = 128 * 1024;

function setup(options?: TerminalStreamOptions) {
  const sent: (string | Buffer)[] = [];
  const socket = Object.assign(new EventEmitter(), {
    send: vi.fn(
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
  const resize = vi.fn().mockResolvedValue(undefined);
  const onInput = vi.fn();
  const controller = new AbortController();
  const done = streamTerminal(
    socket as unknown as WebSocket,
    { stream, resize },
    controller.signal,
    onInput,
    options,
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
    done,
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

describe(streamTerminal.name, () => {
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

  it('fails on an acknowledgement for more bytes than were sent', async () => {
    const { stream, message, outcome } = setup();
    stream.push(Buffer.from('abc'));
    await flush();

    message({ type: 'ack', bytes: 4 });
    await expect(outcome).resolves.toBe('failed');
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

  it('says whose fault it was', async () => {
    const browser = setup();
    browser.message({ type: 'unknown' });
    await expect(browser.done).rejects.toMatchObject({ fault: 'browser' });

    const shell = setup();
    shell.resize.mockRejectedValueOnce(new Error('gone'));
    shell.message({ type: 'resize', cols: 80, rows: 24 });
    await expect(shell.done).rejects.toMatchObject({ fault: 'shell' });

    vi.useFakeTimers();
    const slow = setup();
    slow.stream.push('output');
    await flush();
    vi.advanceTimersByTime(15_000);
    await expect(slow.done).rejects.toMatchObject({ fault: 'slow-browser' });
  });

  it('leaves out `ready` for a browser that has it, and counts bytes', async () => {
    const onBytes = vi.fn();
    const { sent, socket, stream, outcome } = setup({
      sendsReady: false,
      onBytes,
    });
    socket.emit('message', Buffer.from('ls\n'), true);
    stream.push('file');
    stream.push(null);

    await expect(outcome).resolves.toBe('completed');
    expect(sent).toEqual([Buffer.from('file')]);
    expect(onBytes.mock.calls).toEqual([
      ['to_guest', 3],
      ['to_browser', 4],
    ]);
  });
});
