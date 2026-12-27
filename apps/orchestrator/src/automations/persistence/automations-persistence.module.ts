import { Inject, Module } from '@nestjs/common';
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
import {
  SETUP_STATE,
  type SetupState,
} from '../../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../../setup-state/setup-state.module';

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
    SetupStateModule,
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
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
  exports: [
    AutomationsRepository,
    AutomationRunEventsRepository,
    AutomationRunEgressRestoresRepository,
    AutomationRunsRepository,
    WORKFLOW_HISTORY_MAINTENANCE,
    AutomationTriggersRepository,
    WorkflowWebhooksRepository,
  ],
})
export class AutomationsPersistenceModule {
  constructor(
    @Inject(SETUP_STATE) setup: SetupState[],
    workflows: AutomationsRepository,
  ) {
    setup.push(async () => ({ workflow: await workflows.countWorkflows() }));
  }
}
