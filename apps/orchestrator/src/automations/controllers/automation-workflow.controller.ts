import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { ApiRunReceiptDto, ApiRunRequestDto } from '../dto/api-run.dto';
import { AutomationDto, UpdateAutomationDto } from '../dto/automation.dto';
import {
  AutomationRunDto,
  AutomationRunHistoryRowDto,
  ListAutomationRunsQueryDto,
  RunAutomationDto,
  WorkflowRunHistoryPageDto,
  WorkflowRunHistoryQueryDto,
} from '../dto/automation-run.dto';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';
import { AutomationRunRequestsService } from '../services/automation-run-requests.service';
import { AutomationsQueryService } from '../services/automations-query.service';
import { AutomationsService } from '../services/automations.service';
import { automationsOperation } from './automations-operation';

/**
 * One stored workflow: its definition, runs and run history. Register this controller after the
 * other automation controllers so its `/{id}` paths keep their place in the OpenAPI contract.
 */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations/:id')
export class AutomationWorkflowController {
  constructor(
    private readonly queries: AutomationsQueryService,
    private readonly automations: AutomationsService,
    private readonly runRequests: AutomationRunRequestsService,
    private readonly history: AutomationRunHistoryService,
  ) {}

  @Get()
  @ApiOperation(automationsOperation('get'))
  @ApiOkResponse({ type: AutomationDto })
  get(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.queries.get(ownerUserId, id);
  }

  @Patch()
  @ApiOperation(automationsOperation('update'))
  @ApiOkResponse({ type: AutomationDto })
  update(
    @Param('id') id: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body() dto: UpdateAutomationDto,
  ) {
    return this.automations.update(ownerUserId, id, dto);
  }

  @Delete()
  @ApiOperation(automationsOperation('remove'))
  @ApiOkResponse({ type: AutomationDto })
  remove(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.automations.remove(ownerUserId, id);
  }

  @Post('api-runs')
  @ApiOperation(automationsOperation('runFromApi'))
  @ApiCreatedResponse({ type: ApiRunReceiptDto })
  runFromApi(@Param('id') id: string, @Body() dto: ApiRunRequestDto) {
    return this.runRequests.runFromApi(id, dto);
  }

  @Post('runs')
  @ApiOperation(automationsOperation('run'))
  @ApiCreatedResponse({ type: AutomationRunDto })
  run(@Param('id') id: string, @Body() dto: RunAutomationDto) {
    return this.runRequests.run(dto.ownerUserId, id, dto);
  }

  @Post('run-history/search')
  @HttpCode(200)
  @ApiOperation(automationsOperation('searchRunHistory'))
  @ApiOkResponse({ type: WorkflowRunHistoryPageDto })
  searchRunHistory(
    @Param('id') id: string,
    @Body() query: WorkflowRunHistoryQueryDto,
  ) {
    return this.history.searchRunHistory(id, query);
  }

  @Get('run-history')
  @ApiOperation(automationsOperation('listRunHistory'))
  @ApiOkResponse({ type: AutomationRunHistoryRowDto, isArray: true })
  listRunHistory(
    @Param('id') id: string,
    @Query() query: ListAutomationRunsQueryDto,
  ) {
    return this.history.listRunHistory(query.ownerUserId, id, query.limit);
  }

  @Get('runs')
  @ApiOperation(automationsOperation('listRuns'))
  @ApiOkResponse({ type: AutomationRunDto, isArray: true })
  listRuns(
    @Param('id') id: string,
    @Query() query: ListAutomationRunsQueryDto,
  ) {
    return this.history.listRuns(query.ownerUserId, id, query.limit);
  }
}
