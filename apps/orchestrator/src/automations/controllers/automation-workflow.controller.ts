import type { RequestSource } from '@rebroid/core/access/headers';
import {
  apiRunRequestSchema,
  automationRunsQuerySchema,
  runAutomationSchema,
  workflowRunHistoryQuerySchema,
  type ApiRunRequest,
  type AutomationRunsQuery,
  type RunAutomation,
  type WorkflowRunHistoryQuery,
} from '@rebroid/core/contracts/automation-runs';
import {
  updateAutomationSchema,
  type UpdateAutomation,
} from '@rebroid/core/contracts/automations';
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
import { AskedBy } from '../../common/request-source.decorator';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';
import { AutomationRunRequestsService } from '../services/automation-run-requests.service';
import { AutomationsQueryService } from '../services/automations-query.service';
import { AutomationsService } from '../services/automations.service';

/**
 * One stored workflow: its definition, runs and run history.
 */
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
  get(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.queries.get(ownerUserId, id);
  }

  @Patch()
  update(
    @Param('id') id: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body({ schema: updateAutomationSchema }) dto: UpdateAutomation,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.automations.update(ownerUserId, id, dto, askedBy);
  }

  @Delete()
  remove(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.automations.remove(ownerUserId, id);
  }

  @Post('api-runs')
  runFromApi(
    @Param('id') id: string,
    @Body({ schema: apiRunRequestSchema }) dto: ApiRunRequest,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.runRequests.runFromApi(id, dto, askedBy);
  }

  @Post('runs')
  run(
    @Param('id') id: string,
    @Body({ schema: runAutomationSchema }) dto: RunAutomation,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.runRequests.run(dto.ownerUserId, id, dto, askedBy);
  }

  @Post('run-history/search')
  @HttpCode(200)
  searchRunHistory(
    @Param('id') id: string,
    @Body({ schema: workflowRunHistoryQuerySchema })
    query: WorkflowRunHistoryQuery,
  ) {
    return this.history.searchRunHistory(id, query);
  }

  @Get('run-history')
  listRunHistory(
    @Param('id') id: string,
    @Query({ schema: automationRunsQuerySchema }) query: AutomationRunsQuery,
  ) {
    return this.history.listRunHistory(query.ownerUserId, id, query.limit);
  }
}
