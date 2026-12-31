import {
  runAutomationStepsSchema,
  type RunAutomationSteps,
} from '@rebroid/core/contracts/automation-runs';
import { Body, Controller, Post } from '@nestjs/common';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AdHocStepRunsService } from '../services/ad-hoc-step-runs.service';

/** Workflow steps run on a machine without a stored workflow. */
@RequiresFeature('feature.workflows')
@Controller('automations/steps')
export class AdHocStepRunsController {
  constructor(private readonly steps: AdHocStepRunsService) {}

  @Post('runs')
  runSteps(
    @Body({ schema: runAutomationStepsSchema }) dto: RunAutomationSteps,
  ) {
    return this.steps.run(dto);
  }
}
