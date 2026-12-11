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
import { AutomationRunDto, RunAutomationDto } from '../dto/automation-run.dto';
import {
  AutomationTriggerDto,
  AutomationTriggersGridPageDto,
  CreateAutomationTriggerDto,
  ListAutomationTriggersGridQueryDto,
  UpdateAutomationTriggerDto,
} from '../dto/automation-trigger.dto';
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
  @ApiOkResponse({ type: AutomationTriggerDto, isArray: true })
  listTriggers(@Query('ownerUserId') ownerUserId: string) {
    return this.triggers.list(ownerUserId);
  }

  @Get('grid')
  @ApiOperation(automationsOperation('listTriggersGrid'))
  @ApiOkResponse({ type: AutomationTriggersGridPageDto })
  listTriggersGrid(@Query() query: ListAutomationTriggersGridQueryDto) {
    return this.triggers.listGrid(query);
  }

  @Post()
  @ApiOperation(automationsOperation('createTrigger'))
  @ApiCreatedResponse({ type: AutomationTriggerDto })
  createTrigger(@Body() dto: CreateAutomationTriggerDto) {
    return this.triggers.create(dto);
  }

  @Get(':triggerId')
  @ApiOperation(automationsOperation('getTrigger'))
  @ApiOkResponse({ type: AutomationTriggerDto })
  getTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.get(ownerUserId, triggerId);
  }

  @Patch(':triggerId')
  @ApiOperation(automationsOperation('updateTrigger'))
  @ApiOkResponse({ type: AutomationTriggerDto })
  updateTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
    @Body() dto: UpdateAutomationTriggerDto,
  ) {
    return this.triggers.update(ownerUserId, triggerId, dto);
  }

  @Delete(':triggerId')
  @ApiOperation(automationsOperation('removeTrigger'))
  @ApiOkResponse({ type: AutomationTriggerDto })
  removeTrigger(
    @Param('triggerId') triggerId: string,
    @Query('ownerUserId') ownerUserId: string,
  ) {
    return this.triggers.remove(ownerUserId, triggerId);
  }

  @Post(':triggerId/runs')
  @ApiOperation(automationsOperation('runTrigger'))
  @ApiCreatedResponse({ type: AutomationRunDto })
  runTrigger(
    @Param('triggerId') triggerId: string,
    @Body() dto: RunAutomationDto,
  ) {
    return this.triggers.run(dto.ownerUserId, triggerId);
  }
}
