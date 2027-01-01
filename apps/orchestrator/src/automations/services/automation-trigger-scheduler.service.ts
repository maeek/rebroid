import { readStoredTriggerConfig } from '../persistence/stored-trigger-config';
import { textInputOverrides } from '../definition/workflow-inputs';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities';
import type { CronTick } from '../../common/cron-registration';
import {
  nextCronRun,
  normalizeCronExpression,
} from '../../common/cron-schedule';
import {
  AutomationStartPolicy,
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { storedMachineOf } from '@rebroid/core/automation/stored-target';
import { AutomationCronRegistryService } from '../scheduler/automation-cron-registry.service';

export interface ScheduleTriggerConfig {
  inputs?: Record<string, string>;
  cronExpression: string;
  /** For devices only. Starting a virtual machine is a step of the workflow. */
  startPolicy?: AutomationStartPolicy;
}

@Injectable()
export class AutomationTriggerSchedulerService {
  constructor(private readonly cronRegistry: AutomationCronRegistryService) {}

  normalizeConfig(
    triggerType: AutomationTriggerType,
    config: Record<string, unknown>,
    /** Null without a machine. */
    targetKind: WorkflowTargetKind | null,
  ) {
    if (triggerType !== AutomationTriggerType.Schedule) {
      throw new BadRequestException(
        `Automation trigger type "${triggerType}" is not supported yet.`,
      );
    }
    const cronExpressionValue = config.cronExpression;
    if (typeof cronExpressionValue !== 'string') {
      throw new BadRequestException(
        'triggerConfig.cronExpression is required for schedule triggers.',
      );
    }
    const startPolicy =
      config.startPolicy === AutomationStartPolicy.RequireRunning
        ? AutomationStartPolicy.RequireRunning
        : AutomationStartPolicy.StartIfNeeded;

    return {
      cronExpression: normalizeCronExpression(cronExpressionValue),
      ...(config.inputs !== undefined && {
        inputs: textInputOverrides(config.inputs),
      }),
      ...(targetKind === 'device' && { startPolicy }),
    } satisfies ScheduleTriggerConfig;
  }

  nextRunForTrigger(
    triggerType: AutomationTriggerType,
    config: Record<string, unknown>,
  ) {
    if (triggerType !== AutomationTriggerType.Schedule) {
      return null;
    }
    const { cronExpression } = config;
    if (typeof cronExpression !== 'string') {
      throw new BadRequestException(
        'triggerConfig.cronExpression is required for schedule triggers.',
      );
    }
    return nextCronRun(cronExpression);
  }

  parseScheduleConfig(trigger: AutomationTrigger) {
    return this.normalizeConfig(
      AutomationTriggerType.Schedule,
      readStoredTriggerConfig(trigger.triggerConfigJson),
      storedMachineOf(trigger)?.kind ?? null,
    );
  }

  register(trigger: AutomationTrigger, onRun: (tick: CronTick) => void) {
    const cronExpression =
      trigger.triggerType === AutomationTriggerType.Schedule
        ? this.parseScheduleConfig(trigger).cronExpression
        : null;
    this.cronRegistry.registerTrigger(trigger, cronExpression, onRun);
  }

  unregister(triggerId: string) {
    this.cronRegistry.unregisterTrigger(triggerId);
  }
}
