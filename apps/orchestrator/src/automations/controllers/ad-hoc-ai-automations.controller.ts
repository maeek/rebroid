import {
  runAdHocAiSchema,
  suggestAdHocAiPromptsSchema,
  type RunAdHocAi,
  type SuggestAdHocAiPrompts,
} from '@rebroid/core/contracts/automation-ai';
import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AdHocAiAutomationsService } from '../services/ad-hoc-ai-automations.service';

/** Device-agent prompts sent to one target without a stored workflow. */
@Controller('automations/ai')
export class AdHocAiAutomationsController {
  constructor(private readonly adHocAi: AdHocAiAutomationsService) {}

  @RequiresFeature('feature.ai')
  @Post('runs')
  runAdHocAi(@Body({ schema: runAdHocAiSchema }) dto: RunAdHocAi) {
    return this.adHocAi.runAdHocAi(dto);
  }

  @RequiresFeature('feature.ai')
  @Post('suggestions')
  suggestAdHocAiPrompts(
    @Body({ schema: suggestAdHocAiPromptsSchema }) dto: SuggestAdHocAiPrompts,
  ) {
    return this.adHocAi.suggestAdHocAiPrompts(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('run-history')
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
