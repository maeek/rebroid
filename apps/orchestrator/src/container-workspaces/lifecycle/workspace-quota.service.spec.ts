import { Logger } from '@nestjs/common';
import type { CreateContainerWorkspace } from '@rebroid/core/contracts/container-workspaces';
import {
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
const create = async (
  dto: Partial<CreateContainerWorkspace> = {},
  { caller = alice, limit }: { caller?: typeof alice; limit?: number } = {},
) => {
  const { id } = await world.workspaces.create(caller, limit, {
    name: 'Work',
    imageId: 'browser',
    memoryMb: 512,
    cpus: 0.5,
    ...dto,
  });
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
    await create({ start: false });
    const refused = (open: number, limit: number) =>
      new Error(`${open}/${limit}`);
    const ask = (limit: number) =>
      world.rows.transaction((manager) =>
        world.ledger.assertOpenMachineSlot(manager, 'alice', limit, refused),
      );
    await expect(ask(1)).rejects.toThrow('1/1');
    await expect(ask(2)).resolves.toBeUndefined();
  });

  it('does not apply to one that is made without starting', async () => {
    await open();
    await create({ start: false }, { limit: 0 });
    expect(await world.rows.list()).toHaveLength(1);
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
    const stopped = await create({ start: false });
    for (const start of [true, false])
      await expect(create({ start })).rejects.toMatchObject(
        refusedWith(
          'workspace_count_reached',
          'You have reached the limit of containers for your account.',
        ),
      );
    expect(await world.rows.list()).toHaveLength(2);
    await create({ start: false }, { caller: bob });

    // A deleted one makes room, a stopped one is still there.
    await world.workspaces.remove(alice, stopped, { deleteHome: true });
    await world.settled(stopped);
    await create({ start: false });
  });

  it('does not keep those that exist from starting', async () => {
    await open({ maxPerUser: 1 });
    const id = await create({ start: false });
    await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
  });

  it('holds when two are asked for at the same time', async () => {
    await open({ maxPerUser: 1 });
    const answers = await Promise.allSettled([
      create({ start: false }),
      create({ start: false }),
    ]);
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
    await create({ cpus: 1.5, memoryMb: 1_024 });
    await create({ start: false, cpus: 2, memoryMb: 4_096 });
    await expect(create({ cpus: 1 })).rejects.toMatchObject(
      refusedWith(
        'workspace_limit_reached',
        'The container needs 1 CPUs, and 0.5 of 2 are left.',
      ),
    );
    await expect(create({ memoryMb: 3_584 })).rejects.toMatchObject(
      refusedWith(
        'workspace_limit_reached',
        'The container needs 3584 MB of memory, and 3072 of 4096 MB are left.',
      ),
    );
    await create({ cpus: 0.5, memoryMb: 3_072 });
  });

  it('refuses a size that could never start, also without starting', async () => {
    await open({ maxCpus: 2 });
    await expect(create({ start: false, cpus: 3 })).rejects.toMatchObject(
      refusedWith('workspace_limit_reached'),
    );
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
    await create({ memoryMb: 1_536 }, { caller: bob });
    await expect(create({ memoryMb: 1_024 })).rejects.toMatchObject({
      status: 409,
      response: {
        code: 'workspace_host_memory',
        message:
          'The container needs 1024 MB of memory, and the server has 512 MB left.',
        retryable: true,
      },
    });
    await create({ memoryMb: 512 });
  });

  it('must be free now where the server can tell', async () => {
    await open();
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
    try {
      world.host.freeBytes = 1024 ** 3;
      await expect(create({ memoryMb: 2_048 })).rejects.toMatchObject(
        refusedWith('workspace_host_memory'),
      );
      await create({ memoryMb: 1_024 });
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });
});
