import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  AiPromptSuggestionsDto,
  RunAdHocAiAutomationDto,
  SuggestAdHocAiPromptsDto,
} from '../dto/automation-ai-run.dto';
import {
  AutomationAiRunHistoryDto,
  AutomationRunDto,
} from '../dto/automation-run.dto';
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
  @ApiCreatedResponse({ type: AutomationRunDto })
  runAdHocAi(@Body() dto: RunAdHocAiAutomationDto) {
    return this.adHocAi.runAdHocAi(dto);
  }

  @RequiresFeature('feature.ai')
  @Post('suggestions')
  @ApiOperation(automationsOperation('suggestAdHocAiPrompts'))
  @ApiOkResponse({ type: AiPromptSuggestionsDto })
  suggestAdHocAiPrompts(@Body() dto: SuggestAdHocAiPromptsDto) {
    return this.adHocAi.suggestAdHocAiPrompts(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('runs')
  @ApiOperation(automationsOperation('listAdHocAiRuns'))
  @ApiOkResponse({ type: AutomationRunDto, isArray: true })
  listAdHocAiRuns(
    @Query('ownerUserId') ownerUserId: string,
    @Query('targetDeviceId') targetDeviceId: string,
    @Query('limit') limit?: string,
  ) {
    return this.adHocAi.listAdHocAiRuns(
      ownerUserId,
      targetDeviceId,
      limit ? Number(limit) : undefined,
    );
  }

  @RequiresFeature('feature.ai')
  @Get('run-history')
  @ApiOperation(automationsOperation('listAdHocAiRunHistory'))
  @ApiQuery({ name: 'limit', required: false, type: String })
  @ApiQuery({ name: 'attachmentId', required: false, type: String })
  @ApiOkResponse({ type: AutomationAiRunHistoryDto, isArray: true })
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
