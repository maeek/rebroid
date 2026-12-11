import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  ApplicationWorkflowRunDto,
  ApplicationWorkflowRunPageDto,
  ApplicationWorkflowScopeDto,
  ListApplicationWorkflowRunsDto,
} from '../dto/application-workflow-history.dto';
import { AutomationOwnerDto } from '../dto/automation-request-target.dto';
import {
  AutomationRunEventDto,
  AutomationRunEventPageDto,
  AutomationRunEventStreamTokenDto,
} from '../dto/automation-run-event.dto';
import {
  ActiveAutomationRunDto,
  AutomationRunDto,
  ListActiveAutomationRunsQueryDto,
  RunAutomationDto,
  WorkflowRunHistoryPageDto,
  WorkflowRunHistoryQueryDto,
} from '../dto/automation-run.dto';
import { AutomationRunDetailsService } from '../services/automation-run-details.service';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';
import { automationsOperation } from './automations-operation';

/** Runs across workflows and ad-hoc prompts: active runs, history, detail, cancellation and events. */
@ApiTags('automations')
@Controller('automations/runs')
export class AutomationRunsController {
  constructor(
    private readonly history: AutomationRunHistoryService,
    private readonly details: AutomationRunDetailsService,
  ) {}

  @Get('active')
  @ApiOperation(automationsOperation('listActiveRuns'))
  @ApiOkResponse({ type: ActiveAutomationRunDto, isArray: true })
  listActiveRuns(@Query() query: ListActiveAutomationRunsQueryDto) {
    return this.history.listActiveRuns(query.ownerUserId);
  }

  @RequiresFeature('feature.workflows')
  @Get('history')
  @ApiOperation(automationsOperation('listApplicationWorkflowRuns'))
  @ApiOkResponse({ type: ApplicationWorkflowRunPageDto })
  listApplicationWorkflowRuns(@Query() query: ListApplicationWorkflowRunsDto) {
    return this.history.listApplicationWorkflowRuns(query);
  }

  @RequiresFeature('feature.workflows')
  @Get('history/:runId')
  @ApiOperation(automationsOperation('getApplicationWorkflowRun'))
  @ApiOkResponse({ type: ApplicationWorkflowRunDto })
  getApplicationWorkflowRun(
    @Query() query: ApplicationWorkflowScopeDto,
    @Param('runId', ParseUUIDPipe) runId: string,
  ) {
    return this.history.getApplicationWorkflowRun(
      query.ownerUserId,
      query.targetDeviceId,
      runId,
    );
  }

  @Get(':runId')
  @ApiOperation(automationsOperation('getRun'))
  @ApiOkResponse({ type: AutomationRunDto })
  getRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.getRun(ownerUserId, runId);
  }

  @RequiresFeature('feature.workflows')
  @Get(':runId/managed-viewer-target/:targetDeviceId')
  @HttpCode(204)
  @ApiOperation(automationsOperation('assertShortcutViewerTarget'))
  @ApiNoContentResponse()
  assertShortcutViewerTarget(
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('targetDeviceId', ParseUUIDPipe) targetDeviceId: string,
    @Query() query: AutomationOwnerDto,
  ) {
    return this.details.assertShortcutViewerTarget(
      query.ownerUserId,
      runId,
      targetDeviceId,
    );
  }

  @Post(':runId/cancel')
  @ApiOperation(automationsOperation('cancelRun'))
  @ApiOkResponse({ type: AutomationRunDto })
  cancelRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.cancelRun(ownerUserId, runId);
  }

  @Get(':runId/events/conversation')
  @ApiOperation(automationsOperation('listRunConversationEvents'))
  @ApiOkResponse({ type: AutomationRunEventDto, isArray: true })
  listRunConversationEvents(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.listRunConversationEvents(ownerUserId, runId);
  }

  @Get(':runId/events/page')
  @ApiOperation(automationsOperation('listRunEventPage'))
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiOkResponse({ type: AutomationRunEventPageDto })
  listRunEventPage(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
    @Query('after') after?: string,
  ) {
    return this.details.listRunEventPage(
      ownerUserId,
      runId,
      Number(after ?? 0),
    );
  }

  @Post(':runId/events/token')
  @ApiOperation(automationsOperation('createRunEventStreamToken'))
  @ApiCreatedResponse({ type: AutomationRunEventStreamTokenDto })
  createRunEventStreamToken(
    @Param('runId') runId: string,
    @Body() dto: Pick<RunAutomationDto, 'ownerUserId'>,
  ) {
    return this.details.createRunEventStreamToken(dto.ownerUserId, runId);
  }

  @RequiresFeature('feature.workflows')
  @Post('history/search')
  @HttpCode(200)
  @ApiOperation(automationsOperation('searchOwnerRunHistory'))
  @ApiOkResponse({ type: WorkflowRunHistoryPageDto })
  searchOwnerRunHistory(@Body() query: WorkflowRunHistoryQueryDto) {
    return this.history.searchRunHistory(undefined, query);
  }
}
