import { ConflictException } from '@nestjs/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import { runFailures } from '@rebroid/core/automation/run-failures';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { openScheduleWorld } from '../testing/schedule-world';
import {
  machine,
  otherMachines,
  step,
} from '../testing/virtual-machine-run-world';

let world: Awaited<ReturnType<typeof openScheduleWorld>>;
beforeEach(async () => {
  world = await openScheduleWorld();
});
afterEach(async () => {
  await world.close();
});

const tell = step('rebroid.notification.send', {
  id: 'tell',
  with: {
    destination: { id: 'chat' },
    text: { $text: '{target.name}{run.outcome}: {run.error}' },
  },
});
const remove = step('rebroid.vm.delete', {
  id: 'remove',
  with: {
    machine: { $ref: { source: 'runContext', key: 'target' } },
    disks: 'own',
  },
});
const always = (
  ...steps: AutomationDefinitionStep[]
): AutomationDefinitionStep => ({ id: 'end', type: 'always', steps });
const saidOnly = (reason: string) => {
  expect(world.act.mock.calls.map(([{ with: input }]) => input)).toEqual([
    { destination: { id: 'chat' }, text: `failed: ${reason}` },
  ]);
};
const hang = step('machine.waitForState', { with: { state: 'running' } });

it('does the steps at the end of a run that did not get its machine, and skips those that need it', async () => {
  world.prepare.mockImplementation(() => {
    throw new ConflictException(runFailures.hostAway);
  });
  const { id } = await world.start([
    step('machine.start'),
    always(step('machine.shutdown'), remove, tell),
  ]);
  expect(await world.finished(id)).toMatchObject({
    status: 'failed',
    error: runFailures.hostAway,
  });
  saidOnly(runFailures.hostAway);
  expect(await world.results(id)).toMatchObject([
    {
      stepId: 'machine-shutdown',
      status: 'skipped',
      output: { summary: 'Skipped. The run did not get its machine.' },
    },
    { stepId: 'remove', status: 'skipped' },
    { stepId: 'tell', status: 'success' },
    { stepId: 'end', status: 'success' },
  ]);
  expect(world.power.start).not.toHaveBeenCalled();
});

it('tells of a schedule whose machine is refused, in a run that holds no machine', async () => {
  await world.save('virtual-machine', [step('machine.start'), always(tell)]);
  const { id } = await world.schedule();
  world.admit.mockImplementation(() => {
    throw new ConflictException(runFailures.hostAway);
  });
  const { lastStatus } = await world.tick(id);
  expect(lastStatus).toBeDefined();
  const [run] = await world.allRuns();
  expect(run).toMatchObject({
    targetKind: 'none',
    targetDeviceId: run.id,
    automationTriggerId: id,
  });
  expect(await world.finished(run.id)).toMatchObject({
    status: 'failed',
    error: runFailures.hostAway,
  });
  saidOnly(runFailures.hostAway);
  expect(await world.service.get('owner', id)).toMatchObject({
    lastRunId: run.id,
    lastError: runFailures.hostAway,
  });
});

it('tells of a busy machine, but does nothing beside a run of the same workflow on it', async () => {
  world.state.waitFor.mockImplementation(
    (_, { signal }) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  );
  await world.save('virtual-machine', [hang, always(tell)]);
  const { id } = await world.schedule();
  await world.tick(id);
  await vi.waitFor(() => expect(world.state.waitFor).toHaveBeenCalled());
  const [own] = await world.allRuns();

  await world.tick(id);
  const beside = (await world.allRuns()).find((run) => run.id !== own.id)!;
  expect(await world.finished(beside.id)).toMatchObject({
    status: 'failed',
    error: runFailures.virtualMachineBusy,
  });
  expect(world.act).not.toHaveBeenCalled();

  // The same tick, while the machine has a run of another workflow.
  await world.db.query(
    `UPDATE automation_runs SET automationId = 'other' WHERE id = ?`,
    [own.id],
  );
  await world.tick(id);
  await vi.waitFor(() => expect(world.act).toHaveBeenCalled());
  saidOnly(runFailures.virtualMachineBusy);
  await world.runner.cancel('owner', own.id);
});

it('still refuses a person at once', async () => {
  world.admit.mockImplementation(() => {
    throw new ConflictException(runFailures.hostAway);
  });
  const workflow = await world.save('virtual-machine', [
    step('machine.start'),
    always(tell),
  ]);
  await expect(
    world.runner.enqueue(workflow, AutomationRunTrigger.Manual, {
      targetKind: machine.kind,
      targetHostId: machine.hostId,
      targetDeviceId: otherMachines[0].uuid,
    }),
  ).rejects.toThrow(runFailures.hostAway);
  expect(await world.allRuns()).toEqual([]);
});
