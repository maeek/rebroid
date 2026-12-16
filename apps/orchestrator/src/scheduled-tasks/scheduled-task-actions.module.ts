import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { SCHEDULED_TASK_ACTIONS } from './contracts/scheduled-task-actions.port';
import { ScheduledTaskActionsService } from './services/scheduled-task-actions.service';

/** The action registry. Owning modules import this to register their actions. */
@Module({
  imports: [FeatureFlagsModule],
  providers: [
    ScheduledTaskActionsService,
    {
      provide: SCHEDULED_TASK_ACTIONS,
      useExisting: ScheduledTaskActionsService,
    },
  ],
  exports: [ScheduledTaskActionsService, SCHEDULED_TASK_ACTIONS],
})
export class ScheduledTaskActionsModule {}
