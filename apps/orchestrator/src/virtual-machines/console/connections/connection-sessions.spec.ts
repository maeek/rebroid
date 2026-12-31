import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import type { RemoteDesktopSession } from '@rebroid/core/contracts/remote-desktops';
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections';
import { type MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { createFakeRfbServer } from '@rebroid/rfb/testing';
import type { Duplex } from 'node:stream';
import {
  connectionRequest,
  FakeRdpGuest,
} from '../../../console-sessions/rdp/testing/fake-rdp-guest';
import { clientRequest } from '../../../console-sessions/rdp/testing/rdcleanpath-client';
import { FakeSftpFiles } from '../../../console-sessions/ssh/testing/fake-sftp-files';
import {
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from '../../../console-sessions/ssh/testing/fake-ssh-server';
import { StreamRelayError } from '../../../stream-relay/contracts/stream-relay.port';
import type { ConsoleViewer, ViewerClose } from '../../testing/console-viewer';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../../testing/console-world';
import { rdpAnswerOf } from '../../testing/rdp-answer';

const [seedA, seedB] = seedHosts(['a', 'b']);
const { web } = machines;
const { alice, admin } = consoleCallers;

const username = 'user-of-the-guest';
const password = 'pass-word-of-the-guest';
const typedHost = 'shell.example';
const shell = { name: 'Shell', protocol: 'ssh', host: typedHost, port: 22 };
const screen = { name: 'Screen', protocol: 'vnc', host: null, port: 5901 };
const desktop = { name: 'Desktop', protocol: 'rdp', host: null, port: 3390 };

const hostKey = testHostKey();

describe('sessions of linked remote desktops', () => {
  let w: ConsoleWorld;
  let ssh: FakeSshServer;
  let vnc: ReturnType<typeof createFakeRfbServer>;
  let rdp: FakeRdpGuest;
  /** Where typed addresses led to. */
  let typed: [host: string, port: number][];
  /** Where the machine's host connected to. */
  let found: { address: string; port: number }[];
  let streams: Duplex[];

  /** Moves the clock and lets what that triggers run, including the pongs. */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await vi.advanceTimersByTimeAsync(Math.min(left, 500));
      await w.flush(2);
    }
  };

  const closing = async (viewer: ConsoleViewer) => {
    let result: ViewerClose | undefined;
    void viewer.closed.then((value) => {
      result = value;
    });
    for (let step = 0; step < 50 && !result; step += 1) await advance(100);
    if (!result) throw new Error('The viewer did not close.');
    return result;
  };

  const until = async (isDone: () => boolean) => {
    for (let turn = 0; turn < 2_000 && !isDone(); turn += 1) await w.flush(1);
    if (!isDone()) throw new Error('It did not happen.');
  };

  const send = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    payload?: object,
    caller: Record<string, string> = alice,
    ref: MachineRef = web,
  ) =>
    w.app.inject({
      method,
      url: `${w.machineUrl(ref)}/connections${path}`,
      headers: caller,
      payload,
    });

  const create = async (payload: object, ref: MachineRef = web) => {
    const response = await send('POST', '', payload, admin, ref);
    if (response.statusCode !== 201) throw new Error(response.body);
    return response.json<MachineConnection>().id;
  };

  const mint = (
    id: string,
    payload: object = {},
    caller?: Record<string, string>,
    ref?: MachineRef,
  ) => send('POST', `/${id}/sessions`, payload, caller, ref);

  const connect = async (
    id: string,
    payload?: object,
    caller?: Record<string, string>,
  ) => {
    const response = await mint(id, payload, caller);
    if (response.statusCode !== 201) throw new Error(response.body);
    return w.connect(response.json<RemoteDesktopSession>().sessionId);
  };

  const openSsh = async (id: string) => {
    const viewer = await connect(id);
    await viewer.told('sign-in-needed');
    viewer.say({ type: 'sign-in', username, password });
    await viewer.told('ready');
    await until(() => ssh.shell !== null);
    return viewer;
  };

  const openVnc = async (id: string) => {
    const viewer = await connect(id);
    await viewer.told('sign-in-needed');
    viewer.say({ type: 'sign-in', password });
    await viewer.told('ready');
    await viewer.handshake();
    return viewer;
  };

  const openRdp = async (id: string) => {
    const viewer = await connect(id);
    viewer.send(clientRequest(connectionRequest));
    const answer = await rdpAnswerOf(viewer);
    if (answer.error !== null) throw new Error(`Error ${answer.error}.`);
    viewer.send(Buffer.from('credentials'));
    await w.flush(30);
    return viewer;
  };

  const useSsh = (key = hostKey) => {
    ssh = new FakeSshServer([key], passwordOnly(password));
  };

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    vi.useFakeTimers();
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'ssh', seed: seedB },
      ]),
    );
    typed = [];
    found = [];
    streams = [];
    useSsh();
    vnc = createFakeRfbServer({ name: 'Guest', password });
    rdp = new FakeRdpGuest();
    const keep = (stream: Duplex) => {
      streams.push(stream);
      return stream;
    };
    w.relay.openRemote = (host, port) => {
      typed.push([host, port]);
      return Promise.resolve(keep(ssh.connect()));
    };
    w.fake.useGuestEndpoints(({ address, port }) => {
      found.push({ address, port });
      return keep(port === desktop.port ? rdp.connect() : vnc.connect());
    });
  });

  afterEach(async () => {
    await w.close();
  });

  describe('opening one', () => {
    it('signs in for the files alone, and starts neither a shell nor the command', async () => {
      ssh.files = new FakeSftpFiles({
        '/home/ada/a.txt': Buffer.from('hello'),
      });
      const id = await create({
        ...shell,
        options: { command: 'tmux new -A' },
      });
      const { sessionId } = (
        await mint(id, { filesOnly: true })
      ).json<RemoteDesktopSession>();
      const files = async () => {
        const url = `/${id}/sessions/${sessionId}/files`;
        const answer = await send('GET', url);
        return [answer.statusCode, answer.body];
      };

      const viewer = await w.connect(sessionId);
      expect(await viewer.told('sign-in-needed')).not.toHaveProperty('command');
      viewer.say({ type: 'sign-in', username, password });
      await viewer.told('ready');

      expect(await files()).toEqual([200, expect.stringContaining('"a.txt"')]);
      expect(ssh.requests).toEqual(['sftp']);
      expect([ssh.shell, ssh.command, ssh.terminal]).toEqual([
        null,
        null,
        null,
      ]);

      ssh.connections[0].destroy();
      expect(await closing(viewer)).toMatchObject({
        reason: 'upstream_failed',
      });
      expect(await files()).toEqual([
        409,
        expect.stringContaining('remote_session_not_open'),
      ]);
    });

    it('opens no session of an address that changed after it was minted', async () => {
      const id = await create(shell);
      const { sessionId } = (await mint(id)).json<RemoteDesktopSession>();
      await send('PUT', `/${id}`, { ...shell, port: 2222 });

      const viewer = await w.connect(sessionId);

      expect(await closing(viewer)).toMatchObject({ reason: 'denied' });
      expect(typed).toEqual([]);
    });
  });

  it('logs sessions by connection, without an address, identity or sign-in', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          lines.push(JSON.stringify(args));
        },
      );
    }
    const id = await create(shell);
    await openSsh(id);
    await openVnc(await create(screen));
    await openRdp(await create(desktop));
    w.relay.openRemote = () =>
      Promise.reject(new StreamRelayError('target_refused'));
    await closing(await connect(id));

    const logged = lines.join('\n');
    expect(logged).toContain('vm.console.open');
    expect(logged).toContain(`"connectionId":"${id}"`);
    for (const secret of [
      typedHost,
      '192.0.2.',
      password,
      username,
      'credentials',
      hostKey.fingerprint,
      rdp.certificate.fingerprint,
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
