import { describe, it, expect } from 'vitest';
import type { WebSocket } from '@fastify/websocket';
import { EventEmitter } from 'node:events';
import { TextFrameError, WebSocketDuplex } from './websocket-duplex';

class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly sent: Buffer[] = [];
  sendError: Error | null = null;

  send(
    data: Buffer,
    _options: unknown,
    callback: (error?: Error) => void,
  ): void {
    this.sent.push(data);
    callback(this.sendError ?? undefined);
  }
}

const setup = () => {
  const socket = new FakeSocket();
  const duplex = new WebSocketDuplex(socket as unknown as WebSocket);
  return { socket, duplex };
};

describe('WebSocketDuplex', () => {
  it('reads binary frames as one byte stream, whatever their borders', async () => {
    const { socket, duplex } = setup();
    const chunks: Buffer[] = [];
    duplex.on('data', (chunk: Buffer) => chunks.push(chunk));

    socket.emit('message', Buffer.from('RFB '), true);
    socket.emit('message', [Buffer.from('003'), Buffer.from('.008')], true);
    socket.emit('message', new Uint8Array([10]).buffer, true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(Buffer.concat(chunks).toString()).toBe('RFB 003.008\n');
  });

  it('destroys the stream for a text frame', async () => {
    const { socket, duplex } = setup();
    const failure = new Promise<unknown>((resolve) =>
      duplex.once('error', resolve),
    );

    socket.emit('message', Buffer.from('hello'), false);

    const error = await failure;
    expect(error).toBeInstanceOf(TextFrameError);
    expect(duplex.destroyed).toBe(true);
  });

  it('destroys the stream when a browser goes on sending and nobody reads', async () => {
    const { socket, duplex } = setup();
    duplex.on('error', () => undefined);
    const frame = Buffer.alloc(512 * 1024);

    socket.emit('message', frame, true);
    socket.emit('message', frame, true);
    expect(duplex.destroyed).toBe(false);
    socket.emit('message', Buffer.alloc(1), true);

    expect(duplex.destroyed).toBe(true);
    expect(socket.listenerCount('message')).toBe(0);
  });

  it('writes binary frames, and fails a write on a closed socket', async () => {
    const { socket, duplex } = setup();
    await new Promise<void>((resolve) =>
      duplex.write(Buffer.from([1, 2]), () => resolve()),
    );
    expect(socket.sent).toEqual([Buffer.from([1, 2])]);

    socket.readyState = 3;
    const failure = new Promise<unknown>((resolve) =>
      duplex.once('error', resolve),
    );
    duplex.write(Buffer.from([3]));
    expect(await failure).toMatchObject({
      message: 'The viewer connection is closed.',
    });
  });

  it('ends the readable side when the socket closes', async () => {
    const { socket, duplex } = setup();
    duplex.resume();
    const ended = new Promise<void>((resolve) => duplex.once('end', resolve));

    socket.emit('close');

    await ended;
  });

  it('destroys the stream with a socket error and stops listening afterwards', async () => {
    const { socket, duplex } = setup();
    const failure = new Promise<unknown>((resolve) =>
      duplex.once('error', resolve),
    );
    const boom = new Error('boom');

    socket.emit('error', boom);

    expect(await failure).toBe(boom);
    expect(socket.listenerCount('message')).toBe(0);
    expect(socket.listenerCount('close')).toBe(0);
    expect(socket.listenerCount('error')).toBe(0);
  });
});
