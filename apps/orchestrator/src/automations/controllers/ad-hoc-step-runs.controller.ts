import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationRunDto } from '../dto/automation-run.dto';
import { RunAutomationStepDto } from '../dto/automation-step-run.dto';
import { AdHocStepRunsService } from '../services/ad-hoc-step-runs.service';
import { automationsOperation } from './automations-operation';

/** One workflow step tried on a running device from its Workflows tab. */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations/steps')
export class AdHocStepRunsController {
  constructor(private readonly steps: AdHocStepRunsService) {}

  @Post('runs')
  @ApiOperation(automationsOperation('runStep'))
  @ApiCreatedResponse({ type: AutomationRunDto })
  runStep(@Body() dto: RunAutomationStepDto) {
    return this.steps.run(dto);
  }
}
