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
const { web } = machines;
const { alice } = consoleCallers;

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
    describe('on a host with an agent', () => {
      beforeEach(async () => {
        await w.close();
        await start('agent');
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
