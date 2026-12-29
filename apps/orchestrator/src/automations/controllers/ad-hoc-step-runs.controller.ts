import {
  automationRunSchema,
  runAutomationStepsSchema,
  type RunAutomationSteps,
} from '@rebroid/core/contracts/automation-runs';
import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AdHocStepRunsService } from '../services/ad-hoc-step-runs.service';
import { automationsOperation } from './automations-operation';

/** Workflow steps run on a machine without a stored workflow. */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations/steps')
export class AdHocStepRunsController {
  constructor(private readonly steps: AdHocStepRunsService) {}

  @Post('runs')
  @ApiOperation(automationsOperation('runSteps'))
  @ApiCreatedResponse({ standardSchema: automationRunSchema })
  runSteps(
    @Body({ schema: runAutomationStepsSchema }) dto: RunAutomationSteps,
  ) {
    return this.steps.run(dto);
  }
}
