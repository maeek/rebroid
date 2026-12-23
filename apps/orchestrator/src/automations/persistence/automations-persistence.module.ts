import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationRunEgressRestore } from '../entities/automation-run-egress-restore.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { AutomationRunEventsRepository } from './automation-run-events.repository';
import { AutomationRunEgressRestoresRepository } from './automation-run-egress-restores.repository';
import { AutomationRunsRepository } from './automation-runs.repository';
import { AutomationTriggersRepository } from './automation-triggers.repository';
import { AutomationsRepository } from './automations.repository';
import { WorkflowWebhooksRepository } from './workflow-webhooks.repository';
import { automationWriteQueueProvider } from './automation-write-queue';
import { MetricsModule } from '../../metrics/metrics.module';
import { WorkflowTargetsModule } from '../../workflow-targets/workflow-targets.module';
import { WORKFLOW_HISTORY_MAINTENANCE } from '../contracts/workflow-history-maintenance.port';
import { WORKFLOW_INVENTORY } from '../contracts/workflow-inventory.port';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Automation,
      AutomationRun,
      AutomationRunEvent,
      AutomationRunEgressRestore,
      AutomationTrigger,
    ]),
    MetricsModule,
    WorkflowTargetsModule,
  ],
  providers: [
    automationWriteQueueProvider,
    AutomationsRepository,
    AutomationRunEventsRepository,
    AutomationRunEgressRestoresRepository,
    AutomationRunsRepository,
    {
      provide: WORKFLOW_HISTORY_MAINTENANCE,
      useExisting: AutomationRunsRepository,
    },
    { provide: WORKFLOW_INVENTORY, useExisting: AutomationsRepository },
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
  exports: [
    AutomationsRepository,
    AutomationRunEventsRepository,
    AutomationRunEgressRestoresRepository,
    AutomationRunsRepository,
    WORKFLOW_HISTORY_MAINTENANCE,
    WORKFLOW_INVENTORY,
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
})
export class AutomationsPersistenceModule {}
