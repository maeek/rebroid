import { describe, it, expect, afterEach, vi } from 'vitest';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import {
  OfferedIdentities,
  ServerIdentity,
  type IdentityStorage,
} from '../server-identity';
import { SignInExchange } from '../sign-in-exchange';
import { FakeBrowserSocket } from '../testing/fake-browser-socket';
import { receiveSshFile } from './receive-ssh-file';
import { serveSsh } from './serve-ssh';
import type { SshFiles } from './ssh-files';
import { FakeSftpFiles, type FakeEntry } from './testing/fake-sftp-files';
import {
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from './testing/fake-ssh-server';

const hostKey = testHostKey();
const home = '/home/ada';
const code = (name: string) => ({ response: { code: name } });
const until = async (isDone: () => boolean) => {
  const deadline = performance.now() + 4_000;
  while (!isDone()) {
    if (performance.now() > deadline) throw new Error('It did not happen.');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
};
const bytesOf = (length: number) =>
  Buffer.from(Array.from({ length }, (_, index) => index % 251));

describe('the files behind an SSH terminal', () => {
  const sessions: AbortController[] = [];
  afterEach(() => {
    for (const session of sessions.splice(0)) session.abort('closed');
  });

  /** Signs in over a terminal and gives its files. */
  const signIn = async (served: FakeSftpFiles | null) => {
    const server = new FakeSshServer([hostKey], passwordOnly('secret'));
    server.files = served;
    const socket = new FakeBrowserSocket();
    const session = new AbortController();
    sessions.push(session);
    const storage: IdentityStorage = {
      read: () => null,
      pinIfNone: () => Promise.resolve(true),
      trust: () => Promise.resolve(),
    };
    const onInput = vi.fn();
    let files: SshFiles | undefined;
    const ended = serveSsh({
      socket: socket.webSocket,
      signal: session.signal,
      exchange: new SignInExchange(socket.webSocket, session.signal),
      identity: new ServerIdentity(new OfferedIdentities(), 'target', storage),
      open: () => Promise.resolve(server.connect()),
      onInput,
      onEstablished: () => undefined,
      onFiles: (opened) => {
        files = opened;
      },
      onBytes: () => undefined,
    });
    await until(() => socket.texts.some((text) => text.includes('needed')));
    socket.receive(
      JSON.stringify({
        type: 'sign-in',
        username: 'ada',
        password: 'secret',
      }),
      false,
    );
    await until(() => files !== undefined);
    return { server, session, ended, onInput, files: files as SshFiles };
  };
  const start = async (entries: Record<string, FakeEntry>) => {
    const served = new FakeSftpFiles(entries);
    return { served, ...(await signIn(served)) };
  };

  it('asks for nothing until somebody looks at the files', async () => {
    const { server, files, onInput } = await start({});
    expect(server.requests).toEqual([]);
    await files.list('');
    await files.list('');
    expect(server.requests).toEqual(['sftp']);
    expect(onInput).toHaveBeenCalled();
  });

  it('lists folders first and hidden files last, and follows links', async () => {
    const { served, files } = await start({
      [`${home}/notes.txt`]: Buffer.from('hello'),
      [`${home}/.profile`]: Buffer.from('x'),
      [`${home}/reports`]: 'folder',
      [`${home}/reports/may.pdf`]: Buffer.alloc(3),
      [`${home}/data`]: { link: '/srv/data' },
      [`${home}/gone`]: { link: '/srv/gone' },
      [`${home}/queue`]: 'pipe',
      '/srv/data': 'folder',
      '/srv/data/a.csv': Buffer.alloc(1),
    });
    const modifiedAt = new Date(1_800_000_000_000).toISOString();
    expect(await files.list('')).toEqual({
      entries: [
        { name: 'data', kind: 'folder', bytes: null, modifiedAt },
        { name: 'reports', kind: 'folder', bytes: null, modifiedAt },
        { name: 'notes.txt', kind: 'file', bytes: 5, modifiedAt },
        { name: '.profile', kind: 'file', bytes: 1, modifiedAt },
      ],
      truncated: false,
    });
    const names = async (path: string) =>
      (await files.list(path)).entries.map(({ name }) => name);
    expect(await names('reports')).toEqual(['may.pdf']);
    expect(await names('data')).toEqual(['a.csv']);
    await until(() => served.open.size === 0);
  });

  it('says when a folder has more than it lists', async () => {
    const many = Object.fromEntries(
      Array.from({ length: machineFileLimits.entries + 1 }, (_, index) => [
        `${home}/${index}.txt`,
        Buffer.alloc(0),
      ]),
    );
    const { files } = await start(many);
    const { entries, truncated } = await files.list('');
    expect([entries.length, truncated]).toEqual([
      machineFileLimits.entries,
      true,
    ]);
  });

  it.each([Infinity, 10_000])(
    'reads a file in order, also when the computer gives %d bytes at a time',
    async (maxRead) => {
      const content = bytesOf(700_001);
      const { served, files } = await start({ [`${home}/disk.img`]: content });
      served.maxRead = maxRead;
      const { body, bytes } = await files.open('disk.img');
      expect(bytes).toBe(content.length);
      expect((await buffer(body)).equals(content)).toBe(true);
      await until(() => served.open.size === 0);
    },
  );

  it('fails a download when the file became shorter', async () => {
    const { served, files } = await start({
      [`${home}/log.txt`]: bytesOf(500_000),
    });
    const { body } = await files.open('log.txt');
    served.entries.set(`${home}/log.txt`, bytesOf(10));
    await expect(buffer(body)).rejects.toThrow('shorter');
  });

  it('opens nothing that is no file, and says what the computer refused', async () => {
    const { files } = await start({
      [`${home}/reports`]: 'folder',
      [`${home}/queue`]: 'pipe',
      [`${home}/shadow`]: 'forbidden',
    });
    for (const path of ['reports', 'queue', 'missing']) {
      await expect(files.open(path)).rejects.toMatchObject(
        code('remote_file_not_found'),
      );
    }
    await expect(files.open('shadow')).rejects.toMatchObject(
      code('remote_file_refused'),
    );
    await expect(files.list('missing')).rejects.toMatchObject(
      code('remote_file_not_found'),
    );
  });

  it('stores a file without overwriting another', async () => {
    const old = Buffer.from('old');
    const { served, files } = await start({
      [`${home}/reports`]: 'folder',
      [`${home}/reports/may.pdf`]: old,
    });
    const content = bytesOf(300_001);
    const chunks = [content.subarray(0, 7), content.subarray(7)];
    expect(
      await files.store('reports', 'may.pdf', Readable.from(chunks)),
    ).toEqual({ name: 'may (1).pdf' });
    expect(served.entries.get(`${home}/reports/may.pdf`)).toBe(old);
    expect(
      (served.entries.get(`${home}/reports/may (1).pdf`) as Buffer).equals(
        content,
      ),
    ).toBe(true);
    await until(() => served.open.size === 0);
  });

  it('leaves no part of a file that did not fit or was cut off', async () => {
    const { served, files } = await start({});
    served.fullAt = 100_000;
    await expect(
      files.store('', 'big.iso', Readable.from([bytesOf(400_000)])),
    ).rejects.toMatchObject(code('upstream_error'));
    await until(() => !served.entries.has(`${home}/big.iso`));

    const request = Object.assign(new PassThrough(), {
      headers: { 'content-type': 'multipart/form-data; boundary=b' },
    });
    const received = receiveSshFile(
      files,
      { path: '', name: 'cut.txt' },
      request,
    );
    request.write(
      '--b\r\nContent-Disposition: form-data; name="file"; filename="x"\r\n\r\nhalf',
    );
    await until(() => served.entries.has(`${home}/cut.txt`));
    request.destroy();
    await expect(received).rejects.toMatchObject(code('validation'));
    await until(() => !served.entries.has(`${home}/cut.txt`));
  });

  it('stores the file of a request under the name of the query', async () => {
    const { served, files } = await start({});
    const request = Object.assign(
      Readable.from([
        '--b\r\nContent-Disposition: form-data; name="file"; filename="x"\r\n\r\nhello\r\n--b--\r\n',
      ]),
      { headers: { 'content-type': 'multipart/form-data; boundary=b' } },
    );
    expect(
      await receiveSshFile(files, { path: '', name: 'zażółć.txt' }, request),
    ).toEqual({ name: 'zażółć.txt' });
    expect(String(served.entries.get(`${home}/zażółć.txt`))).toBe('hello');
  });

  it('transfers four files at once', async () => {
    const { files } = await start({ [`${home}/a`]: bytesOf(1) });
    const open = await Promise.all([1, 2, 3, 4].map(() => files.open('a')));
    await expect(files.open('a')).rejects.toMatchObject(code('rate_limited'));
    open[0].body.destroy();
    await until(() => open[0].body.closed);
    const next = await files.open('a');
    for (const { body } of [...open, next]) body.destroy();
  });

  it('says that a computer offers no files, and keeps the terminal', async () => {
    const { server, files, session, ended } = await signIn(null);
    await expect(files.list('')).rejects.toMatchObject(
      code('remote_files_unsupported'),
    );
    server.shell?.write('still here');
    session.abort('closed');
    await expect(ended).resolves.toBe('closed');
  });

  it('fails what is under way when the connection ends', async () => {
    const { served, session, files, ended } = await start({
      [`${home}/disk.img`]: bytesOf(5_000_000),
    });
    served.maxRead = 100;
    const { body } = await files.open('disk.img');
    const read = buffer(body);
    session.abort('closed');
    await ended;
    await expect(read).rejects.toThrow();
    await expect(files.list('')).rejects.toBeDefined();
  });

  it('survives a computer that breaks SFTP', async () => {
    const served = new FakeSftpFiles({});
    served.onServe = (sftp) => {
      const { _protocol: protocol, outgoing } = sftp as unknown as {
        _protocol: { channelData: (id: number, data: Buffer) => void };
        outgoing: { id: number };
      };
      protocol.channelData(outgoing.id, Buffer.from([0, 0, 0, 0, 9]));
    };
    const { server, files } = await signIn(served);
    await expect(files.list('')).rejects.toMatchObject(
      code('remote_files_unsupported'),
    );
    expect(server.connections[0].destroyed).toBe(false);
  });
});
