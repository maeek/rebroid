import {
  aiPromptSuggestionsSchema,
  clearedAdHocAiRunsSchema,
  runAdHocAiSchema,
  suggestAdHocAiPromptsSchema,
  type RunAdHocAi,
  type SuggestAdHocAiPrompts,
} from '@rebroid/core/contracts/automation-ai';
import {
  adHocAiRunHistorySchema,
  automationRunSchema,
} from '@rebroid/core/contracts/automation-runs';
import { z } from 'zod';
import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AdHocAiAutomationsService } from '../services/ad-hoc-ai-automations.service';
import { automationsOperation } from './automations-operation';

/** Device-agent prompts sent to one target without a stored workflow. */
@ApiTags('automations')
@Controller('automations/ai')
export class AdHocAiAutomationsController {
  constructor(private readonly adHocAi: AdHocAiAutomationsService) {}

  @RequiresFeature('feature.ai')
  @Post('runs')
  @ApiOperation(automationsOperation('runAdHocAi'))
  @ApiCreatedResponse({ standardSchema: automationRunSchema })
  runAdHocAi(@Body({ schema: runAdHocAiSchema }) dto: RunAdHocAi) {
    return this.adHocAi.runAdHocAi(dto);
  }

  @RequiresFeature('feature.ai')
  @Post('suggestions')
  @ApiOperation(automationsOperation('suggestAdHocAiPrompts'))
  @ApiOkResponse({ standardSchema: aiPromptSuggestionsSchema })
  suggestAdHocAiPrompts(
    @Body({ schema: suggestAdHocAiPromptsSchema }) dto: SuggestAdHocAiPrompts,
  ) {
    return this.adHocAi.suggestAdHocAiPrompts(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('run-history')
  @ApiOperation(automationsOperation('listAdHocAiRunHistory'))
  @ApiQuery({ name: 'limit', required: false, type: String })
  @ApiQuery({ name: 'attachmentId', required: false, type: String })
  @ApiOkResponse({ standardSchema: z.array(adHocAiRunHistorySchema) })
  listAdHocAiRunHistory(
    @Query('ownerUserId') ownerUserId: string,
    @Query('targetDeviceId') targetDeviceId: string,
    @Query('limit') limit?: string,
    @Query('attachmentId') attachmentId?: string,
  ) {
    return this.adHocAi.listAdHocAiRunHistory(
      ownerUserId,
      targetDeviceId,
      limit ? Number(limit) : undefined,
      attachmentId,
    );
  }

  @RequiresFeature('feature.ai')
  @Delete('runs')
  @ApiOperation(automationsOperation('clearAdHocAiRuns'))
  @ApiQuery({ name: 'attachmentId', required: false, type: String })
  @ApiOkResponse({ standardSchema: clearedAdHocAiRunsSchema })
  clearAdHocAiRuns(
    @Query('ownerUserId') ownerUserId: string,
    @Query('targetDeviceId') targetDeviceId: string,
    @Query('attachmentId') attachmentId?: string,
  ) {
    return this.adHocAi.clearAdHocAiRuns(
      ownerUserId,
      targetDeviceId,
      attachmentId,
    );
  }
}
