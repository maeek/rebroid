import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
  type Mock,
} from 'vitest';
import { Logger } from '@nestjs/common';
import {
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { ContainerWorkspacesRestoreMachines } from './container-workspaces-restore-machines';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

let world: WorkspaceWorld;
let machines: ContainerWorkspacesRestoreMachines;
let openDeviceLimit: Mock;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
  openDeviceLimit = vi.fn(async () => undefined);
  machines = new ContainerWorkspacesRestoreMachines(
    world.rows,
    world.workspaces,
    world.status,
    { openDeviceLimit, groupsOf: async () => [] },
    world.hosts,
  );
});
afterEach(() => world.close());

const signal = new AbortController().signal;
const running = async () => {
  const { id } = await world.create();
  expect(await world.settled(id)).toBe(true);
  return id;
};
const stopped = async (id: string) =>
  (await machines.list()).find((machine) => machine.id === id)?.running ===
  false;

describe('the containers that a restore stops', () => {
  it('lists every container, and which ones lose their files', async () => {
    const kept = await running();
    const temporary = await world.addStopped(alice, { keepHome: false });
    const clean = await world.addStopped(alice, { cleanRun: true });

    const listed = await machines.list();

    expect(listed).toHaveLength(3);
    expect(listed).toEqual(
      expect.arrayContaining([
        { id: kept, name: 'Work', running: true, losesFiles: false },
        { id: temporary, name: 'Work', running: false, losesFiles: true },
        { id: clean, name: 'Work', running: false, losesFiles: true },
      ]),
    );
  });

  it('stops one while nothing new may start, and starts it again for its owner', async () => {
    const id = await running();
    await world.admission.close();

    await machines.stopAndWait(id, signal);

    expect(await stopped(id)).toBe(true);
    world.admission.reopen();
    await machines.start(id);
    expect(await world.settled(id)).toBe(true);
    expect(await stopped(id)).toBe(false);
    expect(openDeviceLimit).toHaveBeenCalledWith('alice');
  });
});
