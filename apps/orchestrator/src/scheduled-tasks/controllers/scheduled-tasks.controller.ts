import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { JobStarter } from '../../job-log/job-starter.decorator';
import {
  createScheduledTaskSchema,
  schedulePreviewQuerySchema,
  updateScheduledTaskSchema,
  type CreateScheduledTask,
  type SchedulePreview,
  type SchedulePreviewQuery,
  type ScheduledTask,
  type ScheduledTaskAction,
  type UpdateScheduledTask,
} from '@rebroid/core/contracts/scheduled-tasks';
import { nextCronRun } from '../../common/cron-schedule';
import { ScheduledTasksService } from '../services/scheduled-tasks.service';

/** With this header a change applies only while the stored action type matches its value. */
const expectedActionHeader = 'x-expected-action-type';

@Controller('scheduled-tasks')
export class ScheduledTasksController {
  constructor(private readonly tasks: ScheduledTasksService) {}

  @Get('preview')
  preview(
    @Query({ schema: schedulePreviewQuerySchema }) query: SchedulePreviewQuery,
  ): SchedulePreview {
    return {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      nextRunAt: nextCronRun(query.cronExpression).toISOString(),
    };
  }

  @Get('actions')
  listActions(): ScheduledTaskAction[] {
    return this.tasks.listActions();
  }

  @Get()
  list(): Promise<ScheduledTask[]> {
    return this.tasks.list();
  }

  @Post()
  create(
    @Body({ schema: createScheduledTaskSchema }) dto: CreateScheduledTask,
  ): Promise<ScheduledTask> {
    return this.tasks.create(dto);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<ScheduledTask> {
    return this.tasks.get(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateScheduledTaskSchema }) dto: UpdateScheduledTask,
    @Headers(expectedActionHeader) expectedAction?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.update(id, dto, expectedAction);
  }

  @Post(':id/run')
  runNow(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.runNow(id, expectedAction, startedByUserId);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.remove(id, expectedAction);
  }
}
