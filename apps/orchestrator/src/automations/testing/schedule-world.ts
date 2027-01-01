import { vi } from 'vitest';
import type { CreateAutomationTrigger } from '@rebroid/core/contracts/automation-triggers';
import { NotFoundException } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import {
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationTriggersRepository } from '../persistence/automation-triggers.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationCronRegistryService } from '../scheduler/automation-cron-registry.service';
import { AutomationTriggerSchedulerService } from '../services/automation-trigger-scheduler.service';
import { AutomationTriggersService } from '../services/automation-triggers.service';
import { AutomationsDtoMapper } from '../services/automations-dto-mapper.service';
import { AutomationsQueryService } from '../services/automations-query.service';
import { commandRegistry } from './command-registry';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from './virtual-machine-run-world';

/** Schedules over the real engine and database, with real timers that a test fires by hand. */
export const openScheduleWorld = async () => {
  const world = await openVirtualMachineRunWorld();
  const triggers = new AutomationTriggersRepository(
    world.db.getRepository(AutomationTrigger),
  );
  const automations = new AutomationsRepository(
    world.db.getRepository(Automation),
  );
  const mapper = new AutomationsDtoMapper({ toYaml: () => '' } as never);
  const queries = new AutomationsQueryService(
    automations,
    world.runs,
    mapper,
    commandRegistry(),
  );
  const recorded = vi.spyOn(triggers, 'updateSchedule');
  const open = () => {
    const timers = new SchedulerRegistry();
    const service = new AutomationTriggersService(
      automations,
      triggers,
      world.runner,
      world.starts,
      mapper,
      new AutomationTriggerSchedulerService(
        new AutomationCronRegistryService(timers),
      ),
      queries,
      {
        assertOwnerAccess: async (_owner: string, id: string) => {
          if (id !== 'phone') throw new NotFoundException('No such device.');
          return {};
        },
      } as never,
      world.runs,
      world.targets,
    );
    return { service, timers };
  };
  let current = open();
  /** The workflow as it is saved now. */
  const save = (
    type: WorkflowMachineType | null = 'virtual-machine',
    steps = [step('machine.start')],
  ) => world.db.getRepository(Automation).save(world.edit(steps, type));
  await save();
  const stop = () => {
    for (const [name] of current.timers.getCronJobs())
      current.timers.deleteCronJob(name);
  };
  return {
    ...world,
    triggers,
    queries,
    save,
    get service() {
      return current.service;
    },
    schedule: (fields: Partial<CreateAutomationTrigger> = {}) =>
      current.service.create({
        ownerUserId: 'owner',
        name: 'Nightly start',
        automationId: 'workflow',
        target: machine,
        triggerType: AutomationTriggerType.Schedule,
        triggerConfig: { cronExpression: '0 2 * * *' },
        ...fields,
      }),
    /** Fires a timer and waits until the tick has written what came of it. */
    tick: async (id: string) => {
      const before = recorded.mock.results.length;
      current.timers.getCronJob(`automation-trigger:${id}`).fireOnTick();
      while (recorded.mock.results.length === before)
        await new Promise((resolve) => setImmediate(resolve));
      await recorded.mock.results[before].value;
      return current.service.get('owner', id);
    },
    allRuns: () => world.db.getRepository(AutomationRun).find(),
    restart: async () => {
      stop();
      current = open();
      await current.service.onModuleInit();
    },
    close: async () => {
      stop();
      world.runner.onModuleDestroy();
      await world.db.destroy();
    },
  };
};
