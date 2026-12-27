import {
  automationRunSchema,
  runAutomationStepSchema,
  type RunAutomationStep,
} from '@rebroid/core/contracts/automation-runs';
import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AdHocStepRunsService } from '../services/ad-hoc-step-runs.service';
import { automationsOperation } from './automations-operation';

/** One workflow step tried on a machine from its Workflows tab. */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations/steps')
export class AdHocStepRunsController {
  constructor(private readonly steps: AdHocStepRunsService) {}

  @Post('runs')
  @ApiOperation(automationsOperation('runStep'))
  @ApiCreatedResponse({ standardSchema: automationRunSchema })
  runStep(@Body({ schema: runAutomationStepSchema }) dto: RunAutomationStep) {
    return this.steps.run(dto);
  }
}
