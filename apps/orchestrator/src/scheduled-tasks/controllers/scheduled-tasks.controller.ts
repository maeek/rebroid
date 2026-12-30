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
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JobStarter } from '../../job-log/job-starter.decorator';
import {
  createScheduledTaskSchema,
  schedulePreviewQuerySchema,
  schedulePreviewSchema,
  scheduledTaskActionSchema,
  scheduledTaskSchema,
  updateScheduledTaskSchema,
  type CreateScheduledTask,
  type SchedulePreview,
  type SchedulePreviewQuery,
  type ScheduledTask,
  type ScheduledTaskAction,
  type UpdateScheduledTask,
} from '@rebroid/core/contracts/scheduled-tasks';
import { z } from 'zod';
import { nextCronRun } from '../../common/cron-schedule';
import { ScheduledTasksService } from '../services/scheduled-tasks.service';

const expectedActionHeader = 'x-expected-action-type';
const ApiExpectedAction = () =>
  ApiHeader({
    name: expectedActionHeader,
    required: false,
    description:
      'Apply the operation only while the stored action type matches this value.',
  });

@ApiTags('scheduled-tasks')
@Controller('scheduled-tasks')
export class ScheduledTasksController {
  constructor(private readonly tasks: ScheduledTasksService) {}

  @Get('preview')
  @ApiOkResponse({ standardSchema: schedulePreviewSchema })
  preview(
    @Query({ schema: schedulePreviewQuerySchema }) query: SchedulePreviewQuery,
  ): SchedulePreview {
    return {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      nextRunAt: nextCronRun(query.cronExpression).toISOString(),
    };
  }

  @Get('actions')
  @ApiOkResponse({ standardSchema: z.array(scheduledTaskActionSchema) })
  listActions(): ScheduledTaskAction[] {
    return this.tasks.listActions();
  }

  @Get()
  @ApiOkResponse({ standardSchema: z.array(scheduledTaskSchema) })
  list(): Promise<ScheduledTask[]> {
    return this.tasks.list();
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: scheduledTaskSchema })
  create(
    @Body({ schema: createScheduledTaskSchema }) dto: CreateScheduledTask,
  ): Promise<ScheduledTask> {
    return this.tasks.create(dto);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: scheduledTaskSchema })
  get(@Param('id') id: string): Promise<ScheduledTask> {
    return this.tasks.get(id);
  }

  @Patch(':id')
  @ApiExpectedAction()
  @ApiOkResponse({ standardSchema: scheduledTaskSchema })
  update(
    @Param('id') id: string,
    @Body({ schema: updateScheduledTaskSchema }) dto: UpdateScheduledTask,
    @Headers(expectedActionHeader) expectedAction?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.update(id, dto, expectedAction);
  }

  @Post(':id/run')
  @ApiExpectedAction()
  @ApiOkResponse({ standardSchema: scheduledTaskSchema })
  @ApiConflictResponse({
    description: 'The maintenance task is already running.',
  })
  runNow(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
    @JobStarter() startedByUserId?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.runNow(id, expectedAction, startedByUserId);
  }

  @Delete(':id')
  @ApiExpectedAction()
  @ApiOkResponse({ standardSchema: scheduledTaskSchema })
  remove(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
  ): Promise<ScheduledTask> {
    return this.tasks.remove(id, expectedAction);
  }
}
