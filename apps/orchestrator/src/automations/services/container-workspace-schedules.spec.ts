import { it, expect, beforeEach, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { runFailureOf } from '@rebroid/core/automation/run-failures';
import { AutomationAuthorizationError } from '../runner/automation-run-authorization.service';
import { openScheduleWorld } from '../testing/schedule-world';
import { machine, step } from '../testing/virtual-machine-run-world';
import {
  openStreamWorld,
  type StreamWorld,
} from '../../container-workspaces/streams/testing/stream-world';
import { registerWorkspaceTarget } from '../../container-workspaces/workflows/testing/workspace-target';

const owner = { userId: 'owner', scope: 'owner' } as const;

let world: Awaited<ReturnType<typeof openScheduleWorld>>;
let w: StreamWorld;
let target: { kind: 'container-workspace'; id: string };

beforeEach(async () => {
  Logger.overrideLogger(false);
  world = await openScheduleWorld();
  w = await openStreamWorld();
  registerWorkspaceTarget(world.targets, w);
  target = {
    kind: 'container-workspace',
    id: await w.workspaces.addStopped(owner),
  };
  await world.save('container-workspace', [
    step('machine.start'),
    step('machine.shutdown'),
  ]);
});
afterEach(async () => {
  await world.close();
  await w.close();
});

it('starts and stops the workspace of its owner', async () => {
  const schedule = await world.schedule({ target });
  expect(schedule).toMatchObject({
    target,
    profileMode: null,
    triggerConfig: { cronExpression: '0 2 * * *' },
  });
  const { lastRunId } = await world.tick(schedule.id);
  expect(await world.finished(lastRunId!)).toMatchObject({
    status: 'success',
    targetKind: 'container-workspace',
    targetHostId: 'container-workspaces',
    targetDeviceId: target.id,
  });
  expect((await w.workspaces.workspaces.get(owner, target.id)).state).toBe(
    'stopped',
  );
  expect(w.workspaces.images.pulled).toHaveLength(1);
});

it('refuses the workspace of another account, a workflow of another type and options of a device', async () => {
  const other = await w.workspaces.addStopped();
  await expect(
    world.schedule({ target: { ...target, id: other } }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(world.schedule({ target, profileName: 'work' })).rejects.toThrow(
    'A container workspace takes no profile or startup options.',
  );
  await expect(world.schedule({ target: machine })).rejects.toThrow();
});

it.each<[string, () => unknown]>([
  [
    'containerWorkspacesOff',
    () => w.workspaces.setFeature('feature.container-workspaces', false),
  ],
  [
    'containerWorkspaceLost',
    async () => {
      await w.workspaces.workspaces.remove(owner, target.id, {
        deleteHome: true,
      });
      await w.workspaces.settled(target.id);
    },
  ],
])('skips a tick with the reason %s', async (reason, change) => {
  const { id } = await world.schedule({ target });
  await change();
  const skipped = await world.tick(id);
  expect(skipped).toMatchObject({ lastRunId: null, lastStatus: 'failed' });
  expect(runFailureOf(skipped.lastError!)?.reason).toBe(reason);
  expect(await world.allRuns()).toEqual([]);
});

it('does not start it once the account may no longer', async () => {
  const { id } = await world.schedule({ target });
  world.authorization.assertAllowed.mockRejectedValue(
    new AutomationAuthorizationError(
      'No.',
      'request',
      'authorization_rejected',
      403,
    ),
  );
  await world.tick(id);
  expect((await w.workspaces.workspaces.get(owner, target.id)).state).toBe(
    'stopped',
  );
  expect(w.workspaces.images.pulled).toEqual([]);
});

it('is listed with its workflow, and found by the id of the workspace', async () => {
  await world.schedule({ target });
  const {
    items: [workflow],
  } = await world.queries.listGrid({ ownerUserId: 'owner' });
  expect(workflow).toMatchObject({
    targetDeviceIds: [],
    targetContainerWorkspaces: [{ id: target.id }],
    targetContainers: [],
  });
  const { total } = await world.service.listGrid({
    ownerUserId: 'owner',
    targetDeviceId: target.id,
    targetHostId: 'container-workspaces',
  });
  expect(total).toBe(1);
});
