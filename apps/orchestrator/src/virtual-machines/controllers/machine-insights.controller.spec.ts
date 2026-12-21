import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import { MachineInsightsService } from '../insights/machine-insights.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineInsightsController } from './machine-insights.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };

const url = (ref: { hostId: string; uuid: string }, path: string) =>
  `/virtual-machines/hosts/${ref.hostId}/machines/${ref.uuid}/${path}`;

describe('machine insight routes', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let fake: InMemoryLibvirt;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake, {
      begin: () => ({ finish: () => undefined }),
    });
    const module = await Test.createTestingModule({
      controllers: [MachineInsightsController],
      providers: [
        {
          provide: MachineInsightsService,
          useValue: new MachineInsightsService(fake.insightsPort, world.model),
        },
        {
          provide: FeatureFlagsService,
          useValue: { assertEnabled: () => undefined },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalGuards(
      new FeatureFlagsGuard(new Reflector(), module.get(FeatureFlagsService)),
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const get = (
    ref: { hostId: string; uuid: string },
    path: string,
    headers: Record<string, string> = admin,
  ) => server.inject({ method: 'GET', url: url(ref, path), headers });

  /** Edits the stored definition of the running machine, as the hardware editor would. */
  const editWhileRunning = async () => {
    const definition = await fake.definitionPort.read(machines.web);
    const outcome = await fake.definitionPort.apply(machines.web, {
      expectedRevision: definition.revision,
      resources: { vcpus: 4, memoryMiB: definition.memoryMiB ?? 1024 },
      devices: [
        {
          op: 'add',
          kind: 'interface',
          fields: { sourceType: 'network', network: 'default' },
        },
      ],
    });
    expect(outcome.status).toBe('applied');
  };

  it('lists what a running machine gets at its next start', async () => {
    expect((await get(machines.web, 'definition/pending')).json()).toEqual({
      running: true,
      changes: [],
      xml: { running: expect.any(String), next: expect.any(String) },
    });

    await editWhileRunning();
    const response = await get(machines.web, 'definition/pending');

    expect(response.statusCode).toBe(200);
    const { changes } = response.json();
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'setting:processor',
          area: 'processor',
          kind: null,
          fields: [{ name: 'vcpus', running: '2', next: '4' }],
        }),
        expect.objectContaining({
          scope: 'device',
          kind: 'interface',
          change: 'added',
          area: null,
        }),
      ]),
    );
  });

  it('shows an owner only the changes their editor can make', async () => {
    await editWhileRunning();

    const { changes } = (
      await get(machines.web, 'definition/pending', alice)
    ).json();

    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'setting:processor' }),
        expect.objectContaining({ scope: 'device', kind: 'interface' }),
      ]),
    );
    expect(
      (await get(machines.web, 'definition/pending', bob)).statusCode,
    ).toBe(404);
  });

  it('checks the definition against the host and hides the emulator from owners', async () => {
    const adminReport = (
      await get(machines.web, 'definition/compatibility')
    ).json();
    expect(adminReport.target.emulator).toBe('/usr/bin/qemu-system-x86_64');
    expect(adminReport.options['video.model.type']).toEqual([
      'vga',
      'qxl',
      'virtio',
    ]);

    const ownerReport = (
      await get(machines.web, 'definition/compatibility', alice)
    ).json();
    expect(ownerReport.target.emulator).toBeNull();
    expect(
      ownerReport.checks.every((check: { subject: string }) =>
        /^(setting:vcpus|disk:|interface:|graphics:)/.test(check.subject),
      ),
    ).toBe(true);
    expect(
      (await get(machines.web, 'definition/compatibility', bob)).statusCode,
    ).toBe(404);
  });

  it('reads health and guest details for callers who can see the machine', async () => {
    await editWhileRunning();

    const health = (await get(machines.web, 'health')).json();
    expect(health).toMatchObject({ running: true, pendingChanges: 2 });
    expect(health.disks.length).toBeGreaterThan(0);

    const guest = await get(machines.web, 'guest', alice);
    expect(guest.statusCode).toBe(200);
    expect(guest.json()).toMatchObject({ agent: 'connected' });
    expect((await get(machines.web, 'health', bob)).statusCode).toBe(404);
  });
});
