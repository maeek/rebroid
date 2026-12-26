import { Logger } from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import type {
  MachineConnection,
  MachineConnections,
} from '@rebroid/core/virtual-machines/connections';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { randomUUID } from 'node:crypto';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { MachineConnectionsService } from '../console/connections/machine-connections.service';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../testing/console-world';

const [seedA, seedB] = seedHosts(['a', 'b']);
const { web, ci } = machines;
const { alice, bob } = consoleCallers;

const shell = {
  name: 'Shell',
  protocol: 'ssh',
  host: 'shell.example',
  port: 22,
};
const found = { name: 'Screen', protocol: 'vnc', host: null, port: 5900 };
const defaultOptions = {
  command: '',
  viewOnly: false,
  exclusive: false,
  keyboardLayout: null,
  effects: 'standard',
};
const first = 'a1'.repeat(32);
const second = 'b2'.repeat(32);

const outdated = () =>
  new LibvirtAdapterError('Unsupported', undefined, 'agent_outdated');

describe('MachineConnectionsController', () => {
  let w: ConsoleWorld;

  const start = async (kind: 'local' | 'agent') => {
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind, seed: seedA },
        { id: 'b', kind: 'ssh', seed: seedB },
      ]),
    );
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

  const list = async (
    ref: MachineRef = web,
    caller: Record<string, string> = alice,
  ) => {
    const response = await send('GET', '', undefined, caller, ref);
    expect(response.statusCode).toBe(200);
    return response.json<MachineConnections>();
  };

  const create = async (payload: object = shell) => {
    const response = await send('POST', '', payload);
    if (response.statusCode !== 201) throw new Error(response.body);
    return response.json<MachineConnection>();
  };

  const refusal = async (response: ReturnType<typeof send>) => {
    const answer = await response;
    return [answer.statusCode, answer.json<{ code?: string }>().code];
  };

  /** What a session of the connection checks the computer with. */
  const identityOf = (id: string) => {
    const stored = w.world.metadata
      .connectionsOf(web)
      .find((connection) => connection.id === id);
    if (!stored) throw new Error('No such connection.');
    return w.app.get(MachineConnectionsService).identityOf(web, stored);
  };

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    await start('local');
  });

  afterEach(async () => {
    await w.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('what is saved', () => {
    it('lists none at first, and what a new one can be', async () => {
      expect(await list()).toEqual({
        connections: [],
        typedAddresses: true,
        foundAddresses: 'available',
      });
    });

    it('creates, lists and deletes them without connecting anywhere', async () => {
      const typed = jest.spyOn(w.relay, 'openRemote');
      const one = await create();
      const two = await create(found);

      expect(one).toEqual({
        ...shell,
        id: expect.any(String) as string,
        username: '',
        options: defaultOptions,
        signInId: null,
        identity: { pinned: null, offered: null },
        createdAt: expect.any(String) as string,
      });
      expect((await list()).connections).toEqual([one, two]);

      expect((await send('DELETE', `/${one.id}`)).statusCode).toBe(204);
      expect((await list()).connections).toEqual([two]);
      expect((await send('DELETE', `/${one.id}`)).statusCode).toBe(404);
      expect(typed).not.toHaveBeenCalled();
      expect(w.fake.callCount('openGuest')).toBe(0);
    });

    it('keeps the user name, the settings and the sign-in of each account', async () => {
      const signInId = randomUUID();
      const { id } = await create();
      const saved = {
        ...shell,
        username: 'deploy',
        options: { command: 'tmux attach' },
        signInId,
      };
      const changed = await send('PUT', `/${id}`, saved);
      expect(changed.json()).toMatchObject({
        username: 'deploy',
        options: { ...defaultOptions, command: 'tmux attach' },
        signInId,
      });
      expect((await list()).connections[0]).toMatchObject({ signInId });
      const others = await list(web, consoleCallers.admin);
      expect(others.connections[0]).toMatchObject({
        username: 'deploy',
        signInId: null,
      });
    });

    it('answers 404 outside the caller’s scope and for one of another machine', async () => {
      const { id } = await create();
      const session = `/${id}/sessions`;
      const identity = `/${id}/identity`;
      const trust = { fingerprint: first };

      for (const [caller, ref] of [
        [bob, web],
        [bob, ci],
      ] as const) {
        const answers = await Promise.all([
          send('PUT', `/${id}`, shell, caller, ref),
          send('PUT', identity, trust, caller, ref),
          send('POST', session, {}, caller, ref),
          send('DELETE', `/${id}`, undefined, caller, ref),
        ]);
        expect(answers.map(({ statusCode }) => statusCode)).toEqual([
          404, 404, 404, 404,
        ]);
      }
      expect((await send('GET', '', undefined, bob)).statusCode).toBe(404);
      expect((await send('POST', '', shell, bob)).statusCode).toBe(404);
      expect((await list()).connections).toHaveLength(1);
    });

    it('takes no more than the limit, also when they come at once', async () => {
      const { perMachine } = remoteDesktopLimits;
      for (let count = 1; count < perMachine; count += 1) await create();

      const answers = await Promise.all([
        send('POST', '', shell),
        send('POST', '', shell),
      ]);

      expect(
        answers.map(({ statusCode }) => statusCode).sort((a, b) => a - b),
      ).toEqual([201, 409]);
      expect(await refusal(send('POST', '', shell))).toEqual([
        409,
        'machine_connection_limit_reached',
      ]);
    });

    it.each([
      { ...shell, port: 0 },
      { ...shell, port: 65_536 },
      { ...shell, protocol: 'telnet' },
      { ...shell, host: 'ssh://shell.example' },
      { ...shell, name: '' },
      { name: 'Shell', protocol: 'ssh', port: 22 },
    ])('answers 400 for %j', async (payload) => {
      expect((await send('POST', '', payload)).statusCode).toBe(400);
    });

    it('changes nothing and asks no host while the feature is off, except to delete', async () => {
      const { id } = await create();
      w.features.turnOffRemoteDesktops();

      const off = new FeatureDisabledException(
        'feature.remote-desktops',
      ).getStatus();
      const answers = await Promise.all([
        send('GET', ''),
        send('POST', '', found),
        send('PUT', `/${id}`, { ...shell, name: 'Box' }),
        send('PUT', `/${id}/identity`, { fingerprint: first }),
        send('POST', `/${id}/sessions`, {}),
      ]);

      expect(answers.map(({ statusCode }) => statusCode)).toEqual(
        answers.map(() => off),
      );
      expect(w.fake.callCount('openGuest')).toBe(0);
      expect((await send('DELETE', `/${id}`)).statusCode).toBe(204);
    });

    it('answers 503 while the host is away', async () => {
      w.fake.drop('a');
      await w.flush();

      expect((await send('POST', '', shell)).statusCode).toBe(503);
    });
  });

  describe('a changed one', () => {
    it.each([
      ['protocol', { protocol: 'vnc' }],
      ['host', { host: 'other.example' }],
      ['port', { port: 2222 }],
    ])('forgets its identity with another %s', async (_label, change) => {
      const { id } = await create();
      const identity = identityOf(id);
      await identity.pin(first);
      await identity.accepts(second);

      const response = await send('PUT', `/${id}`, { ...shell, ...change });

      expect(response.json()).toMatchObject({
        id,
        ...shell,
        ...change,
        identity: { pinned: null, offered: null },
      });
      // A session of the old address that is still ending pins and offers nothing for the new one.
      expect(await identity.pin(first)).toBe(false);
      expect((await list()).connections[0].identity).toEqual({
        pinned: null,
        offered: null,
      });
    });

    it('keeps its identity with another name, also while nothing can reach it', async () => {
      const { id } = await create();
      await identityOf(id).pin(first);
      w.relay.installed = false;

      const response = await send('PUT', `/${id}`, { ...shell, name: 'Box' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        name: 'Box',
        identity: { pinned: first, offered: null },
      });
    });

    it('is refused as a new one is, and stays as it was', async () => {
      const { id } = await create();

      expect(
        await refusal(
          send('PUT', `/${id}`, {
            ...shell,
            protocol: 'rdp',
            host: null,
            port: 3389,
          }),
        ),
      ).toEqual([409, 'machine_connection_duplicate']);
      expect((await list()).connections[0]).toMatchObject(shell);
      expect((await send('PUT', `/${randomUUID()}`, shell)).statusCode).toBe(
        404,
      );
    });
  });

  describe('PUT identity', () => {
    it('trusts what the computer offered in the last minutes, and nothing else', async () => {
      const { id } = await create();
      const trust = (fingerprint: string) =>
        send('PUT', `/${id}/identity`, { fingerprint });
      const identity = identityOf(id);
      await identity.pin(first);
      expect(await refusal(trust(second))).toEqual([
        409,
        'remote_identity_not_offered',
      ]);

      expect(await identity.accepts(second)).toBe(false);
      expect((await list()).connections[0].identity).toEqual({
        pinned: first,
        offered: second,
      });
      const trusted = await trust(second);

      expect(trusted.statusCode).toBe(200);
      expect(trusted.json()).toEqual({ pinned: second, offered: null });
    });

    it('takes no offer after 10 minutes, or of another connection', async () => {
      const one = await create();
      const two = await create();
      const identity = identityOf(one.id);
      await identity.pin(first);
      await identity.accepts(second);
      const payload = { fingerprint: second };

      expect(
        (await send('PUT', `/${two.id}/identity`, payload)).statusCode,
      ).toBe(409);
      await jest.advanceTimersByTimeAsync(10 * 60_000);
      expect(
        (await send('PUT', `/${one.id}/identity`, payload)).statusCode,
      ).toBe(409);
    });
  });

  describe('which addresses a new one can have', () => {
    it('refuses the RDP that the console offers anyway, and no other', async () => {
      const rdp = { ...found, protocol: 'rdp', port: 3389 };

      expect(await refusal(send('POST', '', rdp))).toEqual([
        409,
        'machine_connection_duplicate',
      ]);
      await create({ ...rdp, port: 3390 });
      await create({ ...rdp, host: '192.0.2.10' });
      await create({ ...found, port: 3389 });
    });

    it('needs the relay for a typed one, and for a found one on Rebroid’s own host', async () => {
      w.relay.installed = false;

      expect(await list()).toMatchObject({
        typedAddresses: false,
        foundAddresses: 'unsupported',
      });
      expect(await refusal(send('POST', '', shell))).toEqual([
        503,
        'remote_desktop_unavailable',
      ]);
      expect(await refusal(send('POST', '', found))).toEqual([
        422,
        'unsupported',
      ]);
    });

    it('takes only typed ones on a host over SSH', async () => {
      expect((await list(ci, bob)).foundAddresses).toBe('unsupported');
      expect(await refusal(send('POST', '', found, bob, ci))).toEqual([
        422,
        'unsupported',
      ]);
      expect((await send('POST', '', shell, bob, ci)).statusCode).toBe(201);
    });

    describe('on a host with an agent', () => {
      beforeEach(async () => {
        await w.close();
        await start('agent');
      });

      it('takes found ones, and asks the agent once without reaching the guest', async () => {
        const reached = jest.fn();
        w.fake.useGuestEndpoints(() => {
          reached();
          throw new Error('Nothing connects here.');
        });

        expect((await list()).foundAddresses).toBe('available');
        expect((await list(machines.db)).foundAddresses).toBe('available');
        await create(found);

        expect(w.fake.callCount('openGuest')).toBe(1);
        expect(reached).not.toHaveBeenCalled();
      });

      it('says that an agent from before it needs an update, until it has it', async () => {
        w.fake.failNext('openGuest', outdated());
        expect((await list()).foundAddresses).toBe('agent-update-needed');
        // The answer holds for a while, so nothing waits for the agent again.
        expect(await refusal(send('POST', '', found))).toEqual([
          422,
          'agent_outdated',
        ]);
        await create();

        await jest.advanceTimersByTimeAsync(60_000);
        expect((await list()).foundAddresses).toBe('available');
      });

      it('asks an agent once for lists that come at once', async () => {
        const answers = await Promise.all([list(), list(machines.db)]);

        expect(answers.map(({ foundAddresses }) => foundAddresses)).toEqual([
          'available',
          'available',
        ]);
        expect(w.fake.callCount('openGuest')).toBe(1);
      });

      it('does not hold an agent that did not answer against it, and asks again later', async () => {
        w.fake.failNext('openGuest', new LibvirtAdapterError('Timeout'));
        expect((await list()).foundAddresses).toBe('available');

        w.fake.failNext('openGuest', outdated());
        expect((await list()).foundAddresses).toBe('available');
        await jest.advanceTimersByTimeAsync(60_000);
        expect((await list()).foundAddresses).toBe('agent-update-needed');
      });
    });
  });
});
