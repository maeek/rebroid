import {
  apiRunReceiptSchema,
  apiRunRequestSchema,
  automationRunHistoryRowSchema,
  automationRunSchema,
  automationRunsQuerySchema,
  runAutomationSchema,
  workflowRunHistoryPageSchema,
  workflowRunHistoryQuerySchema,
  type ApiRunRequest,
  type AutomationRunsQuery,
  type RunAutomation,
  type WorkflowRunHistoryQuery,
} from '@rebroid/core/contracts/automation-runs';
import {
  automationSchema,
  updateAutomationSchema,
  type UpdateAutomation,
} from '@rebroid/core/contracts/automations';
import { z } from 'zod';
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
  @ApiOkResponse({ standardSchema: automationSchema })
  get(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.queries.get(ownerUserId, id);
  }

  @Patch()
  @ApiOperation(automationsOperation('update'))
  @ApiOkResponse({ standardSchema: automationSchema })
  update(
    @Param('id') id: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body({ schema: updateAutomationSchema }) dto: UpdateAutomation,
  ) {
    return this.automations.update(ownerUserId, id, dto);
  }

  @Delete()
  @ApiOperation(automationsOperation('remove'))
  @ApiOkResponse({ standardSchema: automationSchema })
  remove(@Param('id') id: string, @Query('ownerUserId') ownerUserId: string) {
    return this.automations.remove(ownerUserId, id);
  }

  @Post('api-runs')
  @ApiOperation(automationsOperation('runFromApi'))
  @ApiCreatedResponse({ standardSchema: apiRunReceiptSchema })
  runFromApi(
    @Param('id') id: string,
    @Body({ schema: apiRunRequestSchema }) dto: ApiRunRequest,
  ) {
    return this.runRequests.runFromApi(id, dto);
  }

  @Post('runs')
  @ApiOperation(automationsOperation('run'))
  @ApiCreatedResponse({ standardSchema: automationRunSchema })
  run(
    @Param('id') id: string,
    @Body({ schema: runAutomationSchema }) dto: RunAutomation,
  ) {
    return this.runRequests.run(dto.ownerUserId, id, dto);
  }

  @Post('run-history/search')
  @HttpCode(200)
  @ApiOperation(automationsOperation('searchRunHistory'))
  @ApiOkResponse({ standardSchema: workflowRunHistoryPageSchema })
  searchRunHistory(
    @Param('id') id: string,
    @Body({ schema: workflowRunHistoryQuerySchema })
    query: WorkflowRunHistoryQuery,
  ) {
    return this.history.searchRunHistory(id, query);
  }

  @Get('run-history')
  @ApiOperation(automationsOperation('listRunHistory'))
  @ApiOkResponse({ standardSchema: z.array(automationRunHistoryRowSchema) })
  listRunHistory(
    @Param('id') id: string,
    @Query({ schema: automationRunsQuerySchema }) query: AutomationRunsQuery,
  ) {
    return this.history.listRunHistory(query.ownerUserId, id, query.limit);
  }
}
