import {
  activeAutomationRunSchema,
  applicationWorkflowRunPageSchema,
  applicationWorkflowRunSchema,
  applicationWorkflowRunsQuerySchema,
  applicationWorkflowScopeSchema,
  automationRunEventPageSchema,
  automationRunEventSchema,
  automationRunPictureSchema,
  automationRunSchema,
  busyMachineSchema,
  busyMachinesQuerySchema,
  workflowRunHistoryPageSchema,
  workflowRunHistoryQuerySchema,
  type ApplicationWorkflowRunsQuery,
  type ApplicationWorkflowScope,
  type BusyMachinesQuery,
  type WorkflowRunHistoryQuery,
} from '@rebroid/core/contracts/automation-runs';
import {
  automationOwnerQuerySchema,
  type AutomationOwnerQuery,
} from '@rebroid/core/contracts/automations';
import { z } from 'zod';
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
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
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
  @ApiOkResponse({ standardSchema: z.array(activeAutomationRunSchema) })
  listActiveRuns(
    @Query({ schema: automationOwnerQuerySchema }) query: AutomationOwnerQuery,
  ) {
    return this.history.listActiveRuns(query.ownerUserId);
  }

  @Get('busy-machines')
  @ApiOperation({ summary: 'The machines that queued and active runs hold.' })
  @ApiOkResponse({ standardSchema: z.array(busyMachineSchema) })
  listBusyMachines(
    @Query({ schema: busyMachinesQuerySchema }) query: BusyMachinesQuery,
  ) {
    return this.history.listBusyMachines(query);
  }

  @RequiresFeature('feature.workflows')
  @Get('history')
  @ApiOperation(automationsOperation('listApplicationWorkflowRuns'))
  @ApiOkResponse({ standardSchema: applicationWorkflowRunPageSchema })
  listApplicationWorkflowRuns(
    @Query({ schema: applicationWorkflowRunsQuerySchema })
    query: ApplicationWorkflowRunsQuery,
  ) {
    return this.history.listApplicationWorkflowRuns(query);
  }

  @RequiresFeature('feature.workflows')
  @Get('history/:runId')
  @ApiOperation(automationsOperation('getApplicationWorkflowRun'))
  @ApiOkResponse({ standardSchema: applicationWorkflowRunSchema })
  getApplicationWorkflowRun(
    @Query({ schema: applicationWorkflowScopeSchema })
    query: ApplicationWorkflowScope,
    @Param('runId', ParseUUIDPipe) runId: string,
  ) {
    return this.history.getApplicationWorkflowRun(query, runId);
  }

  @Get(':runId')
  @ApiOperation(automationsOperation('getRun'))
  @ApiOkResponse({ standardSchema: automationRunSchema })
  getRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.getRun(ownerUserId, runId);
  }

  @Get(':runId/picture')
  @ApiOperation(automationsOperation('getRunPicture'))
  @ApiOkResponse({ standardSchema: automationRunPictureSchema })
  getRunPicture(
    @Param('runId') runId: string,
    @Query({ schema: automationOwnerQuerySchema }) query: AutomationOwnerQuery,
  ) {
    return this.details.getRunPicture(query.ownerUserId, runId);
  }

  @RequiresFeature('feature.workflows')
  @Get(':runId/managed-viewer-target/:targetDeviceId')
  @HttpCode(204)
  @ApiOperation(automationsOperation('assertShortcutViewerTarget'))
  @ApiNoContentResponse()
  assertShortcutViewerTarget(
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('targetDeviceId', ParseUUIDPipe) targetDeviceId: string,
    @Query({ schema: automationOwnerQuerySchema }) query: AutomationOwnerQuery,
  ) {
    return this.details.assertShortcutViewerTarget(
      query.ownerUserId,
      runId,
      targetDeviceId,
    );
  }

  @Post(':runId/cancel')
  @ApiOperation(automationsOperation('cancelRun'))
  @ApiOkResponse({ standardSchema: automationRunSchema })
  cancelRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.cancelRun(ownerUserId, runId);
  }

  @Get(':runId/events/conversation')
  @ApiOperation(automationsOperation('listRunConversationEvents'))
  @ApiOkResponse({ standardSchema: z.array(automationRunEventSchema) })
  listRunConversationEvents(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.listRunConversationEvents(ownerUserId, runId);
  }

  @Get(':runId/events/page')
  @ApiOperation(automationsOperation('listRunEventPage'))
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiOkResponse({ standardSchema: automationRunEventPageSchema })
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

  @RequiresFeature('feature.workflows')
  @Post('history/search')
  @HttpCode(200)
  @ApiOperation(automationsOperation('searchOwnerRunHistory'))
  @ApiOkResponse({ standardSchema: workflowRunHistoryPageSchema })
  searchOwnerRunHistory(
    @Body({ schema: workflowRunHistoryQuerySchema })
    query: WorkflowRunHistoryQuery,
  ) {
    return this.history.searchRunHistory(undefined, query);
  }
}
