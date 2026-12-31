import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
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

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };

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
    server = await serveControllers({
      controllers: [MachineDefinitionController],
      providers: [{ provide: MachineDefinitionService, useValue: service }],
      features: { assertEnabled: () => undefined },
    });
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

    it('is allowed for what an owner may set', async () => {
      const { response, kept } = await discardAfter(alice, {
        resources: { vcpus: 4, memoryMiB: 1024 },
        devices: [{ op: 'update', id: 'disk:vda', fields: { bus: 'sata' } }],
      });

      expect(response.statusCode).toBe(200);
      expect(kept).toBe(false);
    });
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
});
