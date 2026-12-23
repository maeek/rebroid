import { Logger } from '@nestjs/common';
import type { MachineStreamEvent } from '@rebroid/core/virtual-machines/stream';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { BrowserGrant } from '../../browser-events/contracts/browser-feed.port';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import {
  InventoryReadModel,
  objectDebounceMs,
} from '../inventory/inventory-read-model.service';
import { VirtualMachineFeed } from './virtual-machine-feed';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const ci = seedB.machines[0];

const grant = (userId: string, scope: BrowserGrant['scope']): BrowserGrant => ({
  userId,
  scope,
  feeds: ['feature.virtual-machines'],
});
const admin = grant('admin', 'all');
const alice = grant('alice', 'owner');
const bob = grant('bob', 'owner');

const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const setup = async () => {
  const owners: Record<string, string> = {
    [`a/${web.uuid}`]: 'alice',
    [`b/${ci.uuid}`]: 'bob',
  };
  const fake = new InMemoryLibvirt([
    { id: 'a', seed: seedA },
    { id: 'b', seed: seedB },
  ]);
  const model = new InventoryReadModel(
    inMemoryHostsPort(fake),
    fake.inventoryPort,
    fake.eventsPort,
    {
      ownerOf: ({ hostId, uuid }: MachineRef) =>
        owners[`${hostId}/${uuid}`] ?? null,
    },
  );
  model.onModuleInit();
  await settle();
  const automation = new ConsoleAutomationState();
  const feed = new VirtualMachineFeed(model, automation);
  const connect = (to: BrowserGrant) => {
    const events: MachineStreamEvent[] = [];
    const close = feed.open(to, (event) => {
      events.push(event as MachineStreamEvent);
    });
    return { events, close };
  };
  return { fake, automation, connect };
};

describe('VirtualMachineFeed', () => {
  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('start with a snapshot of what the caller sees: its machines and every host', async () => {
    const { connect } = await setup();

    const socket = connect(alice);

    expect(socket.events).toEqual([
      {
        kind: 'snapshot',
        hosts: [
          expect.objectContaining({
            hostId: 'a',
            available: true,
            stale: false,
          }),
          expect.objectContaining({ hostId: 'b', available: true }),
        ],
        machines: [
          expect.objectContaining({
            uuid: web.uuid,
            ownerUserId: 'alice',
            state: 'running',
          }),
        ],
      },
    ]);
  });

  it('give `all` every machine', async () => {
    const { connect } = await setup();

    expect(connect(admin).events[0]).toMatchObject({
      kind: 'snapshot',
      machines: { length: 5 },
    });
  });

  it('send a machine change only to the callers who may see it', async () => {
    const { fake, connect } = await setup();
    const forAlice = connect(alice);
    const forBob = connect(bob);
    const forAdmin = connect(admin);

    fake.pauseMachine('a', web.uuid);
    fake.startMachine('a', db.uuid);
    await wait(objectDebounceMs);

    expect(forAlice.events.slice(1)).toEqual([
      {
        kind: 'machine',
        machine: expect.objectContaining({ uuid: web.uuid, state: 'paused' }),
      },
    ]);
    expect(forBob.events.slice(1)).toEqual([]);
    expect(forAdmin.events.slice(1)).toEqual([
      {
        kind: 'machine',
        machine: expect.objectContaining({ uuid: web.uuid, state: 'paused' }),
      },
      {
        kind: 'machine',
        machine: expect.objectContaining({ uuid: db.uuid, state: 'running' }),
      },
    ]);
  });

  it('say which machines an automation holds in the snapshot, for the callers who see them', async () => {
    const { automation, connect } = await setup();
    automation.activate({ hostId: 'a', uuid: web.uuid }, 'block');
    automation.activate({ hostId: 'b', uuid: ci.uuid }, 'allow');

    const forAlice = connect(alice);
    const forAdmin = connect(admin);

    expect(forAlice.events[0]).toHaveProperty('consoles', [
      {
        hostId: 'a',
        uuid: web.uuid,
        console: { automation: 'active', viewerInput: 'block' },
      },
    ]);
    expect(forAdmin.events[0]).toHaveProperty('consoles.length', 2);
  });

  it('leave the consoles out of a snapshot when no automation holds one', async () => {
    const { connect } = await setup();

    expect(connect(admin).events[0]).not.toHaveProperty('consoles');
  });

  it('announce an automation taking and leaving a console, only to callers who see the machine', async () => {
    const { automation, connect } = await setup();
    const forAlice = connect(alice);
    const forBob = connect(bob);

    automation.activate({ hostId: 'a', uuid: web.uuid }, 'allow');
    automation.activate({ hostId: 'a', uuid: web.uuid }, 'block');
    automation.deactivate({ hostId: 'a', uuid: web.uuid });

    expect(forAlice.events.slice(1)).toEqual([
      {
        kind: 'console',
        hostId: 'a',
        uuid: web.uuid,
        console: { automation: 'active', viewerInput: 'allow' },
      },
      {
        kind: 'console',
        hostId: 'a',
        uuid: web.uuid,
        console: { automation: 'active', viewerInput: 'block' },
      },
      {
        kind: 'console',
        hostId: 'a',
        uuid: web.uuid,
        console: { automation: 'idle', viewerInput: 'allow' },
      },
    ]);
    expect(forBob.events.slice(1)).toEqual([]);
  });

  it('announce the removal of a machine the caller was shown, and nothing for others', async () => {
    const { fake, connect } = await setup();
    const forAlice = connect(alice);
    const forBob = connect(bob);

    fake.undefineMachine('a', web.uuid);
    await settle();

    expect(forAlice.events.slice(1)).toEqual([
      { kind: 'machine-removed', hostId: 'a', uuid: web.uuid },
    ]);
    expect(forBob.events.slice(1)).toEqual([]);
  });

  it('announce the machines of a host that was disabled or removed, then the host', async () => {
    const { fake, connect } = await setup();
    const forAlice = connect(alice);
    const forBob = connect(bob);

    fake.disable('a');
    await settle();
    fake.deleteHost('b');
    await settle();

    expect(forAlice.events.slice(1)).toEqual([
      {
        kind: 'host',
        host: expect.objectContaining({ hostId: 'a', stale: true }),
      },
      { kind: 'machine-removed', hostId: 'a', uuid: web.uuid },
      {
        kind: 'host',
        host: expect.objectContaining({
          hostId: 'a',
          state: 'disabled',
          available: false,
        }),
      },
      {
        kind: 'host',
        host: expect.objectContaining({ hostId: 'b', available: false }),
      },
    ]);
    expect(forBob.events.slice(1)).toEqual([
      {
        kind: 'host',
        host: expect.objectContaining({ hostId: 'a', stale: true }),
      },
      {
        kind: 'host',
        host: expect.objectContaining({ hostId: 'a', state: 'disabled' }),
      },
      { kind: 'machine-removed', hostId: 'b', uuid: ci.uuid },
      {
        kind: 'host',
        host: expect.objectContaining({
          hostId: 'b',
          name: 'b',
          available: false,
        }),
      },
    ]);
  });

  it('send host states and freshness, and the rebuilt machines after a resync', async () => {
    const { fake, connect } = await setup();
    const socket = connect(alice);

    fake.drop('a');
    await settle();
    fake.pauseMachine('b', ci.uuid);
    fake.restore('a');
    await settle();

    expect(socket.events.slice(1)).toEqual([
      {
        kind: 'host',
        host: expect.objectContaining({
          hostId: 'a',
          state: 'unreachable',
          stale: true,
        }),
      },
      {
        kind: 'host',
        host: expect.objectContaining({
          hostId: 'a',
          state: 'connected',
          stale: true,
        }),
      },
      {
        kind: 'host-machines',
        host: expect.objectContaining({ hostId: 'a', stale: false }),
        machines: [expect.objectContaining({ uuid: web.uuid })],
      },
    ]);
  });

  it('stops after it is closed', async () => {
    const { fake, automation, connect } = await setup();
    const { events, close } = connect(admin);

    close();
    fake.startMachine('a', db.uuid);
    automation.activate({ hostId: 'a', uuid: web.uuid }, 'block');
    await wait(objectDebounceMs);

    expect(events).toHaveLength(1);
  });
});
