import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { AutomationRunEventsRepository } from './automation-run-events.repository';
import { AutomationRunsRepository } from './automation-runs.repository';
import { AutomationTriggersRepository } from './automation-triggers.repository';
import { AutomationsRepository } from './automations.repository';
import { WorkflowWebhooksRepository } from './workflow-webhooks.repository';
import { automationWriteQueueProvider } from './automation-write-queue';
import { MetricsModule } from '../../metrics/metrics.module';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { WORKFLOW_HISTORY_MAINTENANCE } from '../contracts/workflow-history-maintenance.port';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Automation,
      AutomationRun,
      AutomationRunEvent,
      AutomationTrigger,
    ]),
    MetricsModule,
    AndroidAppsModule,
  ],
  providers: [
    automationWriteQueueProvider,
    AutomationsRepository,
    AutomationRunEventsRepository,
    AutomationRunsRepository,
    {
      provide: WORKFLOW_HISTORY_MAINTENANCE,
      useExisting: AutomationRunsRepository,
    },
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
  exports: [
    AutomationsRepository,
    AutomationRunEventsRepository,
    AutomationRunsRepository,
    WORKFLOW_HISTORY_MAINTENANCE,
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
})
export class AutomationsPersistenceModule {}
