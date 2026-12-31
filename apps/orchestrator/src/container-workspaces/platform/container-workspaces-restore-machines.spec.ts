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
    { openDeviceLimit },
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
