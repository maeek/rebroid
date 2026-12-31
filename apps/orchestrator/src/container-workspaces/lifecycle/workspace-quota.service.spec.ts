import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import {
  type TemplateChanges,
  templateRequest,
} from '../testing/template-request';
import {
  admin,
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
afterEach(() => world.close());

const open = async (settings: Partial<WorkspaceSettings> = {}) => {
  world = await openWorkspaceWorld(settings);
};
/** A small workspace, unless the template says otherwise. */
const create = async (
  { settings, ...template }: TemplateChanges = {},
  { caller = alice, limit }: { caller?: typeof alice; limit?: number } = {},
) => {
  const templateId = await world.addTemplate({
    ...template,
    settings: { memoryMb: 512, cpus: 0.5, ...settings },
  });
  const { id } = await world.create(caller, { templateId }, limit);
  await world.settled(id);
  return id;
};
const refusedWith = (code: string, message?: string) => ({
  status: 409,
  response: { code, ...(message && { message }) },
});

describe('the open-machine limit of an account', () => {
  it('counts workspaces with the other kinds of machine', async () => {
    await open();
    world.ledger.register('devices', async (_manager, owner) =>
      owner === 'alice' ? 1 : 0,
    );
    await create({}, { limit: 2 });
    await expect(create({}, { limit: 2 })).rejects.toMatchObject(
      refusedWith('open_machine_quota_exceeded'),
    );
    await create({}, { caller: bob, limit: 2 });
  });

  it('counts running workspaces against the other kinds', async () => {
    await open();
    await create();
    await world.addStopped();
    const refused = (open: number, limit: number) =>
      new Error(`${open}/${limit}`);
    const ask = (limit: number) =>
      world.rows.transaction((manager) =>
        world.ledger.assertOpenMachineSlot(manager, 'alice', limit, refused),
      );
    await expect(ask(1)).rejects.toThrow('1/1');
    await expect(ask(2)).resolves.toBeUndefined();
  });

  it('frees the place of one that stopped', async () => {
    await open();
    const id = await create({}, { limit: 1 });
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    await create({}, { limit: 1 });
  });
});

describe('the number of workspaces of an account', () => {
  it('counts those that run and those that do not', async () => {
    await open({ maxPerUser: 2 });
    await create();
    const stopped = await world.addStopped();
    await expect(create()).rejects.toMatchObject(
      refusedWith(
        'workspace_count_reached',
        'You have reached the limit of containers for your account.',
      ),
    );
    expect(await world.rows.list()).toHaveLength(2);
    await create({}, { caller: bob });

    // A deleted one makes room, a stopped one is still there.
    await world.workspaces.remove(alice, stopped, { deleteHome: true });
    await world.settled(stopped);
    await create();
  });

  it('is limited for each template too, also for administrators', async () => {
    await open();
    const templateId = await world.addTemplate({
      name: 'Two at most',
      containersPerUser: 2,
    });
    await world.addStopped(alice, { templateId });
    const { id } = await world.create(alice, { templateId });
    await world.settled(id);
    await expect(world.create(alice, { templateId })).rejects.toMatchObject(
      refusedWith(
        'workspace_count_reached',
        'You have reached the limit of containers from this template (2).',
      ),
    );
    // Neither another template nor another account is affected.
    await world.settled((await world.create(alice)).id);
    await world.settled((await world.create(bob, { templateId })).id);

    await world.addStopped(admin, { templateId });
    await world.addStopped(admin, { templateId });
    await expect(world.create(admin, { templateId })).rejects.toMatchObject(
      refusedWith('workspace_count_reached'),
    );
  });

  it('does not keep those that exist from starting', async () => {
    await open({ maxPerUser: 1 });
    const id = await world.addStopped();
    await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
  });

  it('holds when two are asked for at the same time', async () => {
    await open({ maxPerUser: 1 });
    const answers = await Promise.allSettled([create(), create()]);
    expect(answers.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });
});

describe('the limits of workspaces alone', () => {
  it('refuses more running at once than the deployment allows', async () => {
    await open({ maxOpen: 1 });
    await create();
    await expect(create()).rejects.toMatchObject(
      refusedWith('open_machine_quota_exceeded'),
    );
    await create({}, { caller: bob });
  });

  it('adds up the processors and the memory of those that run', async () => {
    await open({ maxCpus: 2, maxMemoryMb: 4_096 });
    await create({ settings: { cpus: 1.5, memoryMb: 1_024 } });
    await world.addStopped(alice, { cpus: 2, memoryMb: 4_096 });
    await expect(create({ settings: { cpus: 1 } })).rejects.toMatchObject(
      refusedWith(
        'workspace_limit_reached',
        'The container needs 1 CPUs, and 0.5 of 2 are left.',
      ),
    );
    await expect(
      create({ settings: { memoryMb: 3_584 } }),
    ).rejects.toMatchObject(
      refusedWith(
        'workspace_limit_reached',
        'The container needs 3584 MB of memory, and 3072 of 4096 MB are left.',
      ),
    );
    await create({ settings: { cpus: 0.5, memoryMb: 3_072 } });
  });

  it('admits a start with the size that the template has now', async () => {
    await open({ maxCpus: 2, maxMemoryMb: 4_096 });
    const templateId = await world.addTemplate();
    const id = await world.addStopped(alice, {
      templateId,
      cpus: 0.5,
      memoryMb: 512,
    });
    await create({ settings: { cpus: 1, memoryMb: 1_024 } });
    await world.templates.update(
      admin,
      templateId,
      templateRequest({ settings: { cpus: 1.5, memoryMb: 1_024 } }),
    );
    await expect(
      world.workspaces.start(alice, undefined, id),
    ).rejects.toMatchObject(refusedWith('workspace_limit_reached'));
    // A refused start leaves the row as it was.
    expect(await world.rows.find(id)).toMatchObject({
      cpus: 0.5,
      desiredState: 'stopped',
      reservation: null,
    });
  });

  it('holds when two are asked for at the same time', async () => {
    await open({ maxOpen: 1 });
    const answers = await Promise.allSettled([create(), create()]);
    expect(answers.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });
});

describe('the memory of the server', () => {
  it('is promised to those that run, whoever owns them', async () => {
    await open();
    world.host.memoryBytes = 2 * 1024 ** 3;
    await create({ settings: { memoryMb: 1_536 } }, { caller: bob });
    await expect(
      create({ settings: { memoryMb: 1_024 } }),
    ).rejects.toMatchObject({
      status: 409,
      response: {
        code: 'workspace_host_memory',
        message:
          'The container needs 1024 MB of memory, and the server has 512 MB left.',
        retryable: true,
      },
    });
    await create({ settings: { memoryMb: 512 } });
  });

  it('must be free now where the server can tell', async () => {
    await open();
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
    try {
      world.host.freeBytes = 1024 ** 3;
      await expect(
        create({ settings: { memoryMb: 2_048 } }),
      ).rejects.toMatchObject(refusedWith('workspace_host_memory'));
      await create({ settings: { memoryMb: 1_024 } });
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });
});
