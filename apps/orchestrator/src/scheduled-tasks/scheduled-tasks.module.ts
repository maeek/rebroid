import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduledTaskActionsModule } from './scheduled-task-actions.module';
import { ScheduledTasksController } from './controllers/scheduled-tasks.controller';
import { ScheduledTask } from './entities/scheduled-task.entity';
import { ScheduledTasksRepository } from './persistence/scheduled-tasks.repository';
import { ScheduledTaskCronRegistryService } from './services/scheduled-task-cron-registry.service';
import { ScheduledTaskPredefinedSeederService } from './services/scheduled-task-predefined-seeder.service';
import { ScheduledTaskRunnerService } from './services/scheduled-task-runner.service';
import { ScheduledTasksService } from './services/scheduled-tasks.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([ScheduledTask]),
    ScheduledTaskActionsModule,
  ],
  controllers: [ScheduledTasksController],
  providers: [
    ScheduledTasksRepository,
    ScheduledTasksService,
    ScheduledTaskCronRegistryService,
    ScheduledTaskPredefinedSeederService,
    ScheduledTaskRunnerService,
  ],
})
export class ScheduledTasksModule {}
