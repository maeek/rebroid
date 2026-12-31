import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { PictureSource } from '@rebroid/rfb';
import { useAdapterLog } from '../log';
import { ScreenEncoder } from './screen-encoder';

/** Speaks as the program does: it answers each command with an update that repeats it, and `end` with its end. */
const program = `#!${process.execPath}
const { Socket } = require('node:net');
// One message after another, each in two parts, as a pipe may bring it.
let last = Promise.resolve();
const write = (kind, body) => {
  const head = Buffer.alloc(5);
  head.writeUInt32BE(body.length + 1);
  head[4] = kind;
  const message = Buffer.concat([head, body]);
  last = last.then(() => {
    process.stdout.write(message.subarray(0, 7));
    return new Promise((resolve) => setTimeout(resolve, 2));
  }).then(() => process.stdout.write(message.subarray(7)));
};
console.error('careful');
const vnc = new Socket({ fd: 3 });
vnc.on('data', (data) => write(1, Buffer.concat([Buffer.from('vnc:'), data])));
vnc.write('hello from the encoder');
setTimeout(() => write(0, Buffer.from('fake')), 20);
process.stdin.on('data', (data) => {
  const line = data.toString().trim();
  if (line === 'refresh') process.exit(1);
  setTimeout(() => write(1, Buffer.from(line + ':' + process.argv.slice(2))), 30);
}).on('end', () => process.exit(0));
`;

describe('ScreenEncoder', () => {
  let dir: string;
  let command: string;
  let server: Server;
  let received: string[];
  const sources: PictureSource[] = [];
  const warn = vi.fn();

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rebroid-encoder-'));
    command = join(dir, 'encoder');
    await writeFile(command, program);
    await chmod(command, 0o755);
    received = [];
    server = createServer((socket) => {
      socket.on('data', (data) => {
        received.push(data.toString());
        socket.write('pixels');
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) =>
      server.listen(join(dir, 'vnc'), resolve),
    );
    warn.mockReset();
    const quiet = () => undefined;
    useAdapterLog({ debug: quiet, info: quiet, warn, error: quiet });
  });

  afterEach(async () => {
    for (const source of sources.splice(0)) source.stop();
    server.close();
    await rm(dir, { recursive: true });
  });

  const dial = () =>
    new Promise<ReturnType<typeof connect>>((resolve) => {
      const socket = connect(join(dir, 'vnc'), () => resolve(socket));
    });
  const open = async (encoder: ScreenEncoder) => {
    const updates: string[] = [];
    const end = vi.fn();
    const source = await encoder.open(dial, {
      update: (message) => updates.push(message.toString()),
      end,
    });
    sources.push(source);
    return { source, updates, end };
  };
  const until = async (condition: () => boolean) => {
    for (let tries = 0; !condition(); tries++) {
      if (tries > 400) throw new Error('It did not happen.');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };

  it('gives the program the VNC connection and passes on what it makes', async () => {
    const { source, updates } = await open(
      new ScreenEncoder({ video: 'software', command }),
    );
    await until(() => updates.length === 1);
    expect(received).toEqual(['hello from the encoder']);
    expect(updates).toEqual(['vnc:pixels']);
    source.limit(3000, 24);
    await until(() => updates.length === 2);
    source.ask();
    await until(() => updates.length === 3);
    expect(updates.slice(1)).toEqual(['limit 3000 24:', 'ask:']);
  });

  it('names the GPU to it', async () => {
    const { source, updates } = await open(
      new ScreenEncoder({ video: '/dev/dri/renderD129', command }),
    );
    await until(() => updates.length === 1);
    source.ask();
    await until(() => updates.length === 2);
    expect(updates[1]).toBe('ask:/dev/dri/renderD129');
  });

  it('logs what it complains about once', async () => {
    const encoder = new ScreenEncoder({ video: 'software', command });
    await open(encoder);
    await until(() => warn.mock.calls.length === 1);
    const second = await open(encoder);
    second.source.refresh();
    await until(() => second.end.mock.calls.length === 1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('careful');
  });

  it('says when the program ends by itself, and not when it was stopped', async () => {
    const encoder = new ScreenEncoder({ video: 'software', command, max: 1 });
    const crashed = await open(encoder);
    crashed.source.refresh();
    await until(() => crashed.end.mock.calls.length === 1);
    const stopped = await open(encoder);
    stopped.source.stop();
    await expect(
      new Promise((resolve) => setTimeout(resolve, 150)),
    ).resolves.toBeUndefined();
    expect(stopped.end).not.toHaveBeenCalled();
    // Both made room for another.
    await open(encoder);
  });

  it('refuses one more than it may run', async () => {
    const encoder = new ScreenEncoder({ video: 'software', command, max: 1 });
    await open(encoder);
    await expect(open(encoder)).rejects.toThrow('too many');
  });

  it('refuses without the program, and without a local socket', async () => {
    const missing = new ScreenEncoder({
      video: 'software',
      command: join(dir, 'missing'),
    });
    await expect(open(missing)).rejects.toThrow('no encoder');
    expect(received).toEqual([]);
    const stream = new PassThrough();
    const encoder = new ScreenEncoder({ video: 'software', command });
    await expect(
      encoder.open(() => Promise.resolve(stream), {
        update: () => undefined,
        end: () => undefined,
      }),
    ).rejects.toThrow('not a local socket');
    expect(stream.destroyed).toBe(true);
  });
});
