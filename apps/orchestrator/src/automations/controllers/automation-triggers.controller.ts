import type { RequestSource } from '@rebroid/core/access/headers';
import {
  runAutomationSchema,
  type RunAutomation,
} from '@rebroid/core/contracts/automation-runs';
import {
  automationTriggersGridQuerySchema,
  createAutomationTriggerSchema,
  updateAutomationTriggerSchema,
  type AutomationTriggersGridQuery,
  type CreateAutomationTrigger,
  type UpdateAutomationTrigger,
} from '@rebroid/core/contracts/automation-triggers';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AskedBy } from '../../common/request-source.decorator';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationTriggersService } from '../services/automation-triggers.service';

/** Schedules and other triggers that start a stored workflow. */
@RequiresFeature('feature.workflows')
@Controller('automations/triggers')
export class AutomationTriggersController {
  constructor(private readonly triggers: AutomationTriggersService) {}

  @Get()
  listTriggers(@Query('ownerUserId') ownerUserId: string) {
    return this.triggers.list(ownerUserId);
  }

  @Get('grid')
  listTriggersGrid(
    @Query({ schema: automationTriggersGridQuerySchema })
    query: AutomationTriggersGridQuery,
  ) {
    return this.triggers.listGrid(query);
  }

  @Post()
  createTrigger(
    @Body({ schema: createAutomationTriggerSchema })
    dto: CreateAutomationTrigger,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.triggers.create(dto, askedBy);
  }

  @Get(':triggerId')
  getTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.get(ownerUserId, triggerId);
  }

  @Patch(':triggerId')
  updateTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body({ schema: updateAutomationTriggerSchema })
    dto: UpdateAutomationTrigger,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.triggers.update(ownerUserId, triggerId, dto, askedBy);
  }

  @Delete(':triggerId')
  removeTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.remove(ownerUserId, triggerId);
  }

  @Post(':triggerId/runs')
  runTrigger(
    @Param('triggerId') triggerId: string,
    @Body({ schema: runAutomationSchema }) dto: RunAutomation,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.triggers.run(dto.ownerUserId, triggerId, askedBy);
  }
}
