import {
  automationRunSchema,
  runAutomationSchema,
  type RunAutomation,
} from '@rebroid/core/contracts/automation-runs';
import {
  automationTriggerSchema,
  automationTriggersGridPageSchema,
  automationTriggersGridQuerySchema,
  createAutomationTriggerSchema,
  updateAutomationTriggerSchema,
  type AutomationTriggersGridQuery,
  type CreateAutomationTrigger,
  type UpdateAutomationTrigger,
} from '@rebroid/core/contracts/automation-triggers';
import { z } from 'zod';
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
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationTriggersService } from '../services/automation-triggers.service';
import { automationsOperation } from './automations-operation';

/** Schedules and other triggers that start a stored workflow. */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations/triggers')
export class AutomationTriggersController {
  constructor(private readonly triggers: AutomationTriggersService) {}

  @Get()
  @ApiOperation(automationsOperation('listTriggers'))
  @ApiOkResponse({ standardSchema: z.array(automationTriggerSchema) })
  listTriggers(@Query('ownerUserId') ownerUserId: string) {
    return this.triggers.list(ownerUserId);
  }

  @Get('grid')
  @ApiOperation(automationsOperation('listTriggersGrid'))
  @ApiOkResponse({ standardSchema: automationTriggersGridPageSchema })
  listTriggersGrid(
    @Query({ schema: automationTriggersGridQuerySchema })
    query: AutomationTriggersGridQuery,
  ) {
    return this.triggers.listGrid(query);
  }

  @Post()
  @ApiOperation(automationsOperation('createTrigger'))
  @ApiCreatedResponse({ standardSchema: automationTriggerSchema })
  createTrigger(
    @Body({ schema: createAutomationTriggerSchema })
    dto: CreateAutomationTrigger,
  ) {
    return this.triggers.create(dto);
  }

  @Get(':triggerId')
  @ApiOperation(automationsOperation('getTrigger'))
  @ApiOkResponse({ standardSchema: automationTriggerSchema })
  getTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.get(ownerUserId, triggerId);
  }

  @Patch(':triggerId')
  @ApiOperation(automationsOperation('updateTrigger'))
  @ApiOkResponse({ standardSchema: automationTriggerSchema })
  updateTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body({ schema: updateAutomationTriggerSchema })
    dto: UpdateAutomationTrigger,
  ) {
    return this.triggers.update(ownerUserId, triggerId, dto);
  }

  @Delete(':triggerId')
  @ApiOperation(automationsOperation('removeTrigger'))
  @ApiOkResponse({ standardSchema: automationTriggerSchema })
  removeTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.remove(ownerUserId, triggerId);
  }

  @Post(':triggerId/runs')
  @ApiOperation(automationsOperation('runTrigger'))
  @ApiCreatedResponse({ standardSchema: automationRunSchema })
  runTrigger(
    @Param('triggerId') triggerId: string,
    @Body({ schema: runAutomationSchema }) dto: RunAutomation,
  ) {
    return this.triggers.run(dto.ownerUserId, triggerId);
  }
}
