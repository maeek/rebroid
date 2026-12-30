import { Module } from '@nestjs/common';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { ReleaseCheckScheduledTaskAction } from './release-check-scheduled-task-action';
import { ReleaseCheckController } from './release-check.controller';
import { ReleaseCheckService } from './release-check.service';

/** Tells administrators about a newer release of Rebroid. It never installs one. */
@Module({
  imports: [ScheduledTaskActionsModule],
  controllers: [ReleaseCheckController],
  providers: [ReleaseCheckService, ReleaseCheckScheduledTaskAction],
})
export class ReleaseCheckModule {}
