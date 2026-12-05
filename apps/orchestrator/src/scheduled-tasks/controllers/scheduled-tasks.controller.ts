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
import {
  CreateScheduledTaskDto,
  SchedulePreviewDto,
  SchedulePreviewQueryDto,
  ScheduledTaskActionDto,
  ScheduledTaskDto,
  UpdateScheduledTaskDto,
} from '../dto/scheduled-task.dto';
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
  @ApiOkResponse({ type: SchedulePreviewDto })
  preview(@Query() query: SchedulePreviewQueryDto): SchedulePreviewDto {
    return {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      nextRunAt: nextCronRun(query.cronExpression).toISOString(),
    };
  }

  @Get('actions')
  @ApiOkResponse({ type: ScheduledTaskActionDto, isArray: true })
  listActions() {
    return this.tasks.listActions();
  }

  @Get()
  @ApiOkResponse({ type: ScheduledTaskDto, isArray: true })
  list() {
    return this.tasks.list();
  }

  @Post()
  @ApiCreatedResponse({ type: ScheduledTaskDto })
  create(@Body() dto: CreateScheduledTaskDto) {
    return this.tasks.create(dto);
  }

  @Get(':id')
  @ApiOkResponse({ type: ScheduledTaskDto })
  get(@Param('id') id: string) {
    return this.tasks.get(id);
  }

  @Patch(':id')
  @ApiExpectedAction()
  @ApiOkResponse({ type: ScheduledTaskDto })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateScheduledTaskDto,
    @Headers(expectedActionHeader) expectedAction?: string,
  ) {
    return this.tasks.update(id, dto, expectedAction);
  }

  @Post(':id/run')
  @ApiExpectedAction()
  @ApiOkResponse({ type: ScheduledTaskDto })
  @ApiConflictResponse({
    description: 'The maintenance task is already running.',
  })
  runNow(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
  ) {
    return this.tasks.runNow(id, expectedAction);
  }

  @Delete(':id')
  @ApiExpectedAction()
  @ApiOkResponse({ type: ScheduledTaskDto })
  remove(
    @Param('id') id: string,
    @Headers(expectedActionHeader) expectedAction?: string,
  ) {
    return this.tasks.remove(id, expectedAction);
  }
}
