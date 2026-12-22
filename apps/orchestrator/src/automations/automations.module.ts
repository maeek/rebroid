import { Module } from '@nestjs/common';
import { AndroidAppsModule } from '../android-apps/android-apps.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { AutomationAiModule } from './ai/automation-ai.module';
import { AutomationCommandsModule } from './commands/automation-commands.module';
import { automationControllers } from './controllers/automation-controllers';
import { WorkflowWebhooksController } from './controllers/workflow-webhooks.controller';
import { AutomationDefinitionModule } from './definition/automation-definition.module';
import { AutomationEventsModule } from './events/automation-events.module';
import { AutomationsPersistenceModule } from './persistence/automations-persistence.module';
import { AutomationExecutionModule } from './runner/automation-execution.module';
import { AutomationSchedulingModule } from './scheduler/automation-scheduling.module';
import { AdHocAiAutomationsService } from './services/ad-hoc-ai-automations.service';
import { AdHocStepRunsService } from './services/ad-hoc-step-runs.service';
import { AutomationRunDetailsService } from './services/automation-run-details.service';
import { AutomationRunHistoryService } from './services/automation-run-history.service';
import { AutomationRunRequestsService } from './services/automation-run-requests.service';
import { AutomationTargetApplicationService } from './services/automation-target-application.service';
import { AutomationTriggersService } from './services/automation-triggers.service';
import { AutomationsDtoMapper } from './services/automations-dto-mapper.service';
import { AutomationsQueryService } from './services/automations-query.service';
import { AutomationsScheduledTaskActions } from './services/automations-scheduled-task-actions';
import { AutomationsService } from './services/automations.service';
import { WorkflowWebhooksService } from './webhooks/workflow-webhooks.service';
import { WorkflowTargetsModule } from '../workflow-targets/workflow-targets.module';

@Module({
  imports: [
    AndroidAppsModule,
    FeatureFlagsModule,
    AutomationsPersistenceModule,
    AutomationCommandsModule,
    AutomationEventsModule,
    AutomationAiModule,
    AutomationDefinitionModule,
    AutomationExecutionModule,
    AutomationSchedulingModule,
    ScheduledTaskActionsModule,
    WorkflowTargetsModule,
  ],
  controllers: [...automationControllers, WorkflowWebhooksController],
  providers: [
    AutomationsScheduledTaskActions,
    AdHocAiAutomationsService,
    AdHocStepRunsService,
    AutomationRunDetailsService,
    AutomationRunHistoryService,
    AutomationRunRequestsService,
    AutomationTargetApplicationService,
    WorkflowWebhooksService,
    AutomationTriggersService,
    AutomationsDtoMapper,
    AutomationsQueryService,
    AutomationsService,
  ],
  exports: [AutomationEventsModule],
})
export class AutomationsModule {}
