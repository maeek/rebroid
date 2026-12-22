import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { MachineDefinitionService } from '../definition/machine-definition.service';
import type {
  MachineActionJournal,
  MachineActionRecord,
} from '../lifecycle/machine-actions';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineDefinitionController } from './machine-definition.controller';
import { requestValidation } from '../testing/request-validation';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };

const url = (ref: { hostId: string; uuid: string }) =>
  `/virtual-machines/hosts/${ref.hostId}/machines/${ref.uuid}/definition`;

describe('machine definition routes', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let fake: InMemoryLibvirt;
  const records: { record: MachineActionRecord; ok: boolean }[] = [];

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    records.length = 0;
    const journal: MachineActionJournal = {
      begin: (record) => ({
        finish: (outcome) => records.push({ record, ok: outcome.ok }),
      }),
    };
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake, journal);
    const service = new MachineDefinitionService(
      fake.definitionPort,
      world.lifecycle,
      world.model,
      fake.insightsPort,
    );
    const module = await Test.createTestingModule({
      controllers: [MachineDefinitionController],
      providers: [
        { provide: MachineDefinitionService, useValue: service },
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
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await server.close();
    await world.close();
  });

  const get = (
    ref: { hostId: string; uuid: string },
    headers: Record<string, string> = admin,
  ) => server.inject({ method: 'GET', url: url(ref), headers });

  const patch = (
    ref: { hostId: string; uuid: string },
    payload: unknown,
    headers: Record<string, string> = admin,
  ) =>
    server.inject({
      method: 'PATCH',
      url: url(ref),
      headers,
      payload: payload as object,
    });

  it('reads resources and devices without the console password', async () => {
    const response = await get(machines.web);

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      resources: { vcpus: 2, memoryMiB: 1024 },
      persistent: true,
      running: true,
    });
    expect(body.revision).toMatch(/^[0-9a-f]{64}$/);
    expect(body.devices.map((device: { id: string }) => device.id)).toEqual([
      'disk:vda',
      'disk:sda',
      expect.stringMatching(/^interface:/),
      'graphics:0',
    ]);
    expect(JSON.stringify(body)).not.toContain('console-secret');
  });

  it('reserves advanced hardware for administrators even when an owner knows its id', async () => {
    const expectedRevision = (await get(machines.web)).json().revision;
    const add = {
      expectedRevision,
      devices: [
        {
          op: 'add',
          kind: 'tpm',
          xml: '<tpm model="tpm-crb"><backend type="emulator"/></tpm>',
        },
      ],
    };
    expect((await patch(machines.web, add, alice)).statusCode).toBe(422);
    const saved = await patch(machines.web, add);
    expect(saved.statusCode).toBe(200);
    expect(saved.body).toContain('tpm:0');
    expect((await get(machines.web, alice)).body).not.toContain('tpm:0');
    const remove = {
      expectedRevision: saved.json().revision,
      devices: [{ op: 'remove', id: 'tpm:0' }],
    };
    expect((await patch(machines.web, remove, alice)).statusCode).toBe(422);
    expect((await patch(machines.web, remove)).statusCode).toBe(200);
  });

  it('allows only administrators to discover host devices', async () => {
    const path = url(machines.web) + '/host-devices';
    expect(
      (await server.inject({ method: 'GET', url: path, headers: alice }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await server.inject({ method: 'GET', url: path, headers: admin })
      ).json(),
    ).toEqual([]);
  });

  it('drops the changes a running machine waits for', async () => {
    const before = (await get(machines.web)).json();
    const edited = await patch(machines.web, {
      expectedRevision: before.revision,
      resources: { vcpus: 4, memoryMiB: 1024 },
      devices: [],
    });
    expect(edited.json().appliesAt).toBe('next-start');
    const pending = await fake.insightsPort.pendingChanges(machines.web);
    expect(pending.changes).not.toHaveLength(0);

    const discard = (expectedRevision: string, headers = admin) =>
      server.inject({
        method: 'POST',
        url: url(machines.web) + '/pending/discard',
        headers,
        payload: { expectedRevision },
      });
    expect((await discard(before.revision)).statusCode).toBe(409);
    expect((await discard(edited.json().revision, bob)).statusCode).toBe(404);
    const response = await discard(edited.json().revision, alice);

    expect(response.statusCode).toBe(200);
    expect(response.json().resources).toEqual({ vcpus: 2, memoryMiB: 1024 });
    expect(
      (await fake.insightsPort.pendingChanges(machines.web)).changes,
    ).toEqual([]);
  });

  describe('an owner discarding what waits for the next start', () => {
    type Change = { resources?: object; devices: object[]; tuning?: object };
    const discardAfter = async (
      headers: Record<string, string>,
      change: Change,
    ) => {
      const { revision } = (await get(machines.web)).json();
      const edited = await patch(
        machines.web,
        { expectedRevision: revision, ...change },
        headers,
      );
      expect(edited.statusCode).toBe(200);
      expect(edited.json().appliesAt).toBe('next-start');
      const saved = edited.json().revision as string;
      const response = await server.inject({
        method: 'POST',
        url: url(machines.web) + '/pending/discard',
        headers: alice,
        payload: { expectedRevision: saved },
      });
      const { revision: now } = (await get(machines.web)).json();
      return { response, kept: now === saved };
    };

    it.each<[string, Change]>([
      [
        'a disk limit',
        {
          devices: [
            { op: 'update', id: 'disk:vda', fields: { readIopsSec: 100 } },
          ],
        },
      ],
      [
        'a disk that was made read-only',
        {
          devices: [
            { op: 'update', id: 'disk:vda', fields: { readOnly: true } },
          ],
        },
      ],
      ['a removed device', { devices: [{ op: 'remove', id: 'disk:sda' }] }],
      ['processor shares', { devices: [], tuning: { shares: '512' } }],
      [
        'a limit next to a change of their own kind',
        {
          resources: { vcpus: 4, memoryMiB: 1024 },
          devices: [],
          tuning: { shares: '512' },
        },
      ],
    ])('is refused for %s', async (_name, change) => {
      const { response, kept } = await discardAfter(admin, change);

      expect(response.statusCode).toBe(403);
      expect(response.body).toContain('pending_reserved_hardware');
      expect(kept).toBe(true);
    });

    it('is allowed for what an owner may set', async () => {
      const { response, kept } = await discardAfter(alice, {
        resources: { vcpus: 4, memoryMiB: 1024 },
        devices: [{ op: 'update', id: 'disk:vda', fields: { bus: 'sata' } }],
      });

      expect(response.statusCode).toBe(200);
      expect(kept).toBe(false);
    });
  });

  it('lets an owner read their machine and hides another’s', async () => {
    expect((await get(machines.web, alice)).statusCode).toBe(200);
    expect((await get(machines.web, bob)).statusCode).toBe(404);
  });

  it('applies a change to a shut off machine at once and returns the new definition', async () => {
    const before = (await get(machines.db)).json();

    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      resources: { vcpus: 6, memoryMiB: 8192 },
      devices: [
        { op: 'update', id: 'disk:vda', fields: { bus: 'sata' } },
        {
          op: 'add',
          id: 'draft',
          kind: 'disk',
          fields: { target: 'vdb', file: '/images/extra.qcow2' },
        },
      ],
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.appliesAt).toBe('already');
    expect(body.revision).not.toBe(before.revision);
    expect(body.resources).toEqual({ vcpus: 6, memoryMiB: 8192 });
    expect(body.devices.map((device: { id: string }) => device.id)).toEqual([
      'disk:vda',
      'disk:vdb',
    ]);
    expect(body.devices[0].fields.bus).toBe('sata');
    // The inventory follows the edit.
    await expect(
      world.model.getMachine({ userId: 'admin', scope: 'all' }, machines.db),
    ).resolves.toMatchObject({
      machine: { vcpus: 6, disks: [{ target: 'vda', bus: 'sata' }, {}] },
    });
    expect(records).toEqual([
      expect.objectContaining({
        ok: true,
        record: expect.objectContaining({ action: 'edit-definition' }),
      }),
    ]);
  });

  it('tells a running machine the change comes at its next start', async () => {
    const before = (await get(machines.web)).json();

    const response = await patch(machines.web, {
      expectedRevision: before.revision,
      devices: [{ op: 'remove', id: 'disk:sda' }],
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().appliesAt).toBe('next-start');
    // The running machine keeps what it runs with.
    await expect(
      world.model.getMachine({ userId: 'admin', scope: 'all' }, machines.web),
    ).resolves.toMatchObject({ machine: { disks: [{}, {}] } });
  });

  it('answers a stale revision with 409', async () => {
    const before = (await get(machines.db)).json();
    await patch(machines.db, {
      expectedRevision: before.revision,
      resources: { vcpus: 2, memoryMiB: 512 },
      devices: [],
    });

    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      resources: { vcpus: 3, memoryMiB: 512 },
      devices: [],
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'definition_conflict' });
    expect(records.map(({ ok }) => ok)).toEqual([true, false]);
  });

  it('answers refused parts with 422 and changes nothing', async () => {
    const before = (await get(machines.db)).json();

    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      resources: { vcpus: 0, memoryMiB: 512 },
      devices: [
        {
          op: 'add',
          id: 'd1',
          kind: 'disk',
          fields: { target: 'vda', file: '/x' },
        },
        { op: 'update', id: 'disk:vda', xml: '<interface/>' },
      ],
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'definition_invalid',
      errors: expect.arrayContaining([
        { deviceId: null, field: 'vcpus', code: 'invalid' },
      ]),
    });
    expect((await get(machines.db)).json().revision).toBe(before.revision);
  });

  it('reports every refused device in one answer', async () => {
    const before = (await get(machines.db)).json();

    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      devices: [
        {
          op: 'add',
          id: 'd1',
          kind: 'disk',
          fields: { target: 'vda', file: '/x' },
        },
        { op: 'update', id: 'disk:vda', xml: '<interface/>' },
        { op: 'remove', id: 'disk:nope' },
      ],
    });

    expect(response.json().errors).toEqual(
      expect.arrayContaining([
        { deviceId: 'disk:vda', field: 'xml', code: 'kind_changed' },
        { deviceId: 'disk:nope', field: null, code: 'not_found' },
      ]),
    );
  });

  it('lets an owner change resources and device settings on their own machine', async () => {
    const before = (await get(machines.web, alice)).json();
    const nic = before.devices.find(
      (device: { kind: string }) => device.kind === 'interface',
    );

    const response = await patch(
      machines.web,
      {
        expectedRevision: before.revision,
        resources: { vcpus: 3, memoryMiB: 2048 },
        devices: [
          { op: 'update', id: 'disk:vda', fields: { bus: 'sata' } },
          { op: 'update', id: nic.id, fields: { model: 'e1000e' } },
          { op: 'remove', id: 'disk:sda' },
        ],
      },
      alice,
    );

    expect(response.statusCode).toBe(200);
    expect(response.json().resources).toEqual({ vcpus: 3, memoryMiB: 2048 });
  });

  it('refuses an owner what a device connects to and raw XML, naming each part', async () => {
    const before = (await get(machines.web, alice)).json();
    const disk = before.devices.find(
      (device: { kind: string }) => device.kind === 'disk',
    );

    const response = await patch(
      machines.web,
      {
        expectedRevision: before.revision,
        devices: [
          { op: 'update', id: disk.id, fields: { file: '/etc/shadow' } },
          { op: 'update', id: disk.id, xml: '<disk/>' },
          {
            op: 'update',
            id: disk.id,
            fields: { ' bus': 'sata', bus: 'sata', toString: 'x', pool: null },
          },
        ],
      },
      alice,
    );

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'definition_invalid',
      errors: [
        { deviceId: disk.id, field: 'file', code: 'rejected' },
        { deviceId: disk.id, field: null, code: 'rejected' },
        { deviceId: disk.id, field: ' bus', code: 'rejected' },
        { deviceId: disk.id, field: 'toString', code: 'rejected' },
        { deviceId: disk.id, field: 'pool', code: 'rejected' },
      ],
    });
    expect((await get(machines.web, alice)).json().revision).toBe(
      before.revision,
    );
  });

  it.each([
    ['disk:vda', { format: 'raw' }],
    ['disk:vda', { device: 'cdrom' }],
    ['disk:sda', { device: 'disk' }],
    ['disk:sda', { readOnly: false }],
    ['disk:vda', { totalBytesSec: null }],
    ['graphics:0', { address: '0.0.0.0' }],
    ['disk:vda', { somethingNew: true }],
  ])('refuses an owner the settings of %s in %j', async (id, fields) => {
    const { revision } = (await get(machines.web, alice)).json();

    const response = await patch(
      machines.web,
      { expectedRevision: revision, devices: [{ op: 'update', id, fields }] },
      alice,
    );

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      { deviceId: id, field: Object.keys(fields)[0], code: 'rejected' },
    ]);
    expect((await get(machines.web, alice)).json().revision).toBe(revision);
  });

  it.each(['disk', 'interface', 'graphics'])(
    'refuses an owner a new %s device, which connects to the defaults',
    async (kind) => {
      const { revision } = (await get(machines.web, alice)).json();

      const response = await patch(
        machines.web,
        {
          expectedRevision: revision,
          devices: [{ op: 'add', id: 'new:0', kind, fields: {} }],
        },
        alice,
      );

      expect(response.statusCode).toBe(422);
      expect(response.json().errors).toEqual([
        { deviceId: 'new:0', field: null, code: 'rejected' },
      ]);
    },
  );

  it('refuses an owner a device the definition does not have', async () => {
    const { revision } = (await get(machines.web, alice)).json();

    const response = await patch(
      machines.web,
      {
        expectedRevision: revision,
        devices: [
          { op: 'update', id: 'disk:vdz', fields: { file: '/etc/shadow' } },
        ],
      },
      alice,
    );

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      { deviceId: 'disk:vdz', field: null, code: 'not_found' },
    ]);
  });

  it('judges an owner’s change against the revision it is applied to', async () => {
    const before = (await get(machines.web, alice)).json();
    const nic = before.devices.find(
      (device: { kind: string }) => device.kind === 'interface',
    );
    // An administrator's change gives the machine a device the owner's change
    // names, while the owner's change waits behind it.
    const added = {
      op: 'add',
      id: 'draft',
      kind: 'disk',
      fields: { target: 'vdb', file: '/images/extra.qcow2' },
    };
    const [saved, response] = await Promise.all([
      patch(machines.web, {
        expectedRevision: before.revision,
        devices: [added, { op: 'remove', id: nic.id }],
      }),
      patch(
        machines.web,
        {
          expectedRevision: before.revision,
          devices: [
            { op: 'update', id: 'disk:vdb', fields: { file: '/etc/shadow' } },
          ],
        },
        alice,
      ),
    ]);

    expect(saved.statusCode).toBe(200);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'definition_conflict' });
    expect((await get(machines.web)).json().revision).toBe(
      saved.json().revision,
    );
  });

  it('still lets an administrator change what a device connects to', async () => {
    const before = (await get(machines.db)).json();
    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      devices: [
        {
          op: 'add',
          id: 'draft',
          kind: 'disk',
          fields: { target: 'vdb', file: '/images/extra.qcow2' },
        },
      ],
    });
    expect(response.statusCode).toBe(200);
  });

  it('hides other callers’ machines and refuses malformed bodies', async () => {
    const before = (await get(machines.db)).json();
    const change = { expectedRevision: before.revision, devices: [] };

    const foreign = await patch(machines.web, change, bob);
    const malformed = await patch(machines.db, { devices: [] });
    const unknownOp = await patch(machines.db, {
      expectedRevision: before.revision,
      devices: [{ op: 'explode' }],
    });

    const unknownPart = await patch(machines.db, {
      ...change,
      resources: { vcpus: 1, memoryMiB: 512, more: 1 },
    });
    const longTuning = await patch(machines.db, {
      ...change,
      tuning: { bootOrder: 'x'.repeat(16_385) },
    });

    expect(foreign.statusCode).toBe(404);
    expect(malformed.statusCode).toBe(400);
    expect(unknownOp.statusCode).toBe(400);
    expect(unknownPart.json()).toMatchObject({ fields: ['resources'] });
    expect(longTuning.json()).toMatchObject({ fields: ['tuning'] });
  });

  it('answers a host that cannot be reached with 503', async () => {
    const before = (await get(machines.db)).json();
    fake.failNext('applyDefinition', new LibvirtAdapterError('ConnectionLost'));

    const response = await patch(machines.db, {
      expectedRevision: before.revision,
      devices: [],
    });

    expect(response.statusCode).toBe(503);
  });
});
