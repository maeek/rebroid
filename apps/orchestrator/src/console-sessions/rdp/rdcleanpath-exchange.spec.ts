import { describe, it, expect } from 'vitest';
import { maxRequestBytes, RdCleanPathSyntaxError } from './rdcleanpath';
import { RdCleanPathExchange } from './rdcleanpath-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { connectionRequest } from './testing/fake-rdp-guest';
import { clientRequest, readAnswer } from './testing/rdcleanpath-client';

describe('RdCleanPathExchange', () => {
  const start = () => {
    const socket = new FakeBrowserSocket();
    return { socket, exchange: new RdCleanPathExchange(socket.webSocket) };
  };
  const bytes = clientRequest(connectionRequest);

  it('reads a request that comes in one message or byte by byte', async () => {
    const whole = start();
    whole.socket.receive(bytes);
    const split = start();
    for (const byte of bytes) split.socket.receive(Buffer.from([byte]));

    await expect(whole.exchange.request).resolves.toEqual(bytes);
    await expect(split.exchange.request).resolves.toEqual(bytes);
  });

  it.each([
    ['text', (socket: FakeBrowserSocket) => socket.receive('hello', false)],
    ['another protocol', (socket: FakeBrowserSocket) => socket.receive('RFB')],
    [
      'bytes after the request',
      (socket: FakeBrowserSocket) =>
        socket.receive(Buffer.concat([bytes, Buffer.from([0])])),
    ],
    [
      'a request that is too long',
      (socket: FakeBrowserSocket) =>
        socket.receive(Buffer.alloc(maxRequestBytes * 4, 0x30)),
    ],
  ])('refuses %s', async (_label, send) => {
    const { socket, exchange } = start();

    send(socket);

    await expect(exchange.request).rejects.toThrow(RdCleanPathSyntaxError);
  });

  it('refuses a browser that goes on before it is answered', async () => {
    const { socket, exchange } = start();
    socket.receive(bytes);
    await exchange.request;

    socket.receive('early');

    expect(() => exchange.accept(Buffer.from('answer'))).toThrow(
      RdCleanPathSyntaxError,
    );
    expect(socket.sent).toEqual([]);
  });

  it('answers once and leaves what follows to the next reader', async () => {
    const { socket, exchange } = start();
    socket.receive(bytes);
    await exchange.request;

    exchange.accept(Buffer.from('answer'));
    exchange.refuse(1);

    expect(socket.sent).toEqual([Buffer.from('answer')]);
    expect(socket.listenerCount('message')).toBe(0);
  });

  it('says why there is no session, once, also before the request came', () => {
    const { socket, exchange } = start();

    exchange.refuse(0x4002);
    exchange.refuse(1);

    expect(socket.sent.map((answer) => readAnswer(answer).error)).toEqual([
      0x4002,
    ]);
  });

  it('sends nothing to a browser that has gone', () => {
    const { socket, exchange } = start();
    socket.close();

    exchange.refuse(1);

    expect(socket.sent).toEqual([]);
  });
});
