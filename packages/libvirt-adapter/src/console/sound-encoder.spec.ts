import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SoundSource } from '@rebroid/rfb';
import { useAdapterLog } from '../log';
import { SoundEncoder } from './sound-encoder';

/** Speaks as the program does: ready, then a packet with what the VNC server said. It fails when that is `break`. */
const program = `#!${process.execPath}
const { Socket } = require('node:net');
const message = (kind, body) => {
  const head = Buffer.alloc(5);
  head.writeUInt32BE(body.length + 1);
  head[4] = kind;
  return Buffer.concat([head, body]);
};
const vnc = new Socket({ fd: 3 });
vnc.on('data', (data) => {
  if (data.toString() === 'break') {
    console.error('no sound today');
    process.exit(1);
  }
  process.stdout.write(Buffer.concat([message(0, Buffer.alloc(0)), message(1, data)]));
});
vnc.write('hello');
process.stdin.resume().on('end', () => process.exit(0));
`;

describe('SoundEncoder', () => {
  let dir: string;
  let command: string;
  let server: Server;
  let answer = '';
  const sources: SoundSource[] = [];
  const warn = vi.fn();

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rebroid-sound-'));
    command = join(dir, 'encoder');
    await writeFile(command, program);
    await chmod(command, 0o755);
    server = createServer((socket) => {
      socket.on('data', () => socket.write(answer));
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

  const open = async () => {
    const heard: string[] = [];
    let changed: () => void = () => undefined;
    const tell = (what: string) => {
      heard.push(what);
      changed();
    };
    const source = await new SoundEncoder({ command }).open(
      () =>
        new Promise((resolve) => {
          const socket = connect(join(dir, 'vnc'), () => resolve(socket));
        }),
      {
        begin: () => tell('begin'),
        packet: (opus) => tell(opus.toString()),
        end: () => tell('end'),
      },
    );
    sources.push(source);
    const hears = (count: number) =>
      new Promise<void>((resolve) => {
        changed = () => heard.length >= count && resolve();
        changed();
      });
    return { source, heard, hears };
  };

  it('says that there is sound, and passes on its packets', async () => {
    answer = 'la';
    const { source, heard, hears } = await open();
    await hears(2);
    source.stop();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(heard).toEqual(['begin', 'la']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('says when the program ends by itself, and logs why', async () => {
    answer = 'break';
    const { heard, hears } = await open();
    await hears(1);
    expect(heard).toEqual(['end']);
    expect(warn.mock.calls[0][0]).toContain('no sound today');
  });
});
