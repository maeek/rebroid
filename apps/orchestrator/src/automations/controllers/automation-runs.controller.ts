import {
  applicationWorkflowRunsQuerySchema,
  applicationWorkflowScopeSchema,
  automationRunPictureQuerySchema,
  busyMachinesQuerySchema,
  workflowRunHistoryQuerySchema,
  type ApplicationWorkflowRunsQuery,
  type ApplicationWorkflowScope,
  type AutomationRunPictureQuery,
  type BusyMachinesQuery,
  type WorkflowRunHistoryQuery,
} from '@rebroid/core/contracts/automation-runs';
import {
  automationOwnerQuerySchema,
  type AutomationOwnerQuery,
} from '@rebroid/core/contracts/automations';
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
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationRunDetailsService } from '../services/automation-run-details.service';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';

/** Runs across workflows and ad-hoc prompts: active runs, history, detail, cancellation and events. */
@Controller('automations/runs')
export class AutomationRunsController {
  constructor(
    private readonly history: AutomationRunHistoryService,
    private readonly details: AutomationRunDetailsService,
  ) {}

  @Get('active')
  listActiveRuns(
    @Query({ schema: automationOwnerQuerySchema }) query: AutomationOwnerQuery,
  ) {
    return this.history.listActiveRuns(query.ownerUserId);
  }

  @Get('busy-machines')
  listBusyMachines(
    @Query({ schema: busyMachinesQuerySchema }) query: BusyMachinesQuery,
  ) {
    return this.history.listBusyMachines(query);
  }

  @RequiresFeature('feature.workflows')
  @Get('history')
  listApplicationWorkflowRuns(
    @Query({ schema: applicationWorkflowRunsQuerySchema })
    query: ApplicationWorkflowRunsQuery,
  ) {
    return this.history.listApplicationWorkflowRuns(query);
  }

  @RequiresFeature('feature.workflows')
  @Get('history/:runId')
  getApplicationWorkflowRun(
    @Query({ schema: applicationWorkflowScopeSchema })
    query: ApplicationWorkflowScope,
    @Param('runId', ParseUUIDPipe) runId: string,
  ) {
    return this.history.getApplicationWorkflowRun(query, runId);
  }

  @Get(':runId')
  getRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.getRun(ownerUserId, runId);
  }

  @Get(':runId/picture')
  getRunPicture(
    @Param('runId') runId: string,
    @Query({ schema: automationRunPictureQuerySchema })
    { ownerUserId, maxSide }: AutomationRunPictureQuery,
  ) {
    return this.details.getRunPicture(ownerUserId, runId, maxSide);
  }

  @RequiresFeature('feature.workflows')
  @Get(':runId/managed-viewer-target/:targetDeviceId')
  @HttpCode(204)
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
  cancelRun(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.cancelRun(ownerUserId, runId);
  }

  @Get(':runId/events/conversation')
  listRunConversationEvents(
    @Param('runId') runId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.details.listRunConversationEvents(ownerUserId, runId);
  }

  @Get(':runId/events/page')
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
  searchOwnerRunHistory(
    @Body({ schema: workflowRunHistoryQuerySchema })
    query: WorkflowRunHistoryQuery,
  ) {
    return this.history.searchRunHistory(undefined, query);
  }
}
