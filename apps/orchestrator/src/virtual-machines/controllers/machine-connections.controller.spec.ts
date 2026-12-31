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
import type {
  MachineConnection,
  MachineConnections,
} from '@rebroid/core/virtual-machines/connections';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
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
    vi.useFakeTimers();
    await start('local');
  });

  afterEach(async () => {
    await w.close();
  });

  describe('what is saved', () => {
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

    describe('on a host with an agent', () => {
      beforeEach(async () => {
        await w.close();
        await start('agent');
      });

      it('takes found ones, and asks the agent once without reaching the guest', async () => {
        const reached = vi.fn();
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

        await vi.advanceTimersByTimeAsync(60_000);
        expect((await list()).foundAddresses).toBe('available');
      });
    });
  });
});
