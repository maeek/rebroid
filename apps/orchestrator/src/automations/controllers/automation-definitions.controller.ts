import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  AutomationDto,
  AutomationOptionDto,
  AutomationsGridPageDto,
  CreateAutomationDto,
  ListAutomationsGridQueryDto,
  RunnableAutomationOptionDto,
} from '../dto/automation.dto';
import { AutomationsQueryService } from '../services/automations-query.service';
import { AutomationsService } from '../services/automations.service';
import { automationsOperation } from './automations-operation';

/** The owner's stored workflows as a collection. One workflow lives in AutomationWorkflowController. */
@ApiTags('automations')
@RequiresFeature('feature.workflows')
@Controller('automations')
export class AutomationDefinitionsController {
  constructor(
    private readonly queries: AutomationsQueryService,
    private readonly automations: AutomationsService,
  ) {}

  @Get()
  @ApiOperation(automationsOperation('list'))
  @ApiOkResponse({ type: AutomationDto, isArray: true })
  list(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.list(ownerUserId);
  }

  @Get('grid')
  @ApiOperation(automationsOperation('listGrid'))
  @ApiOkResponse({ type: AutomationsGridPageDto })
  listGrid(@Query() query: ListAutomationsGridQueryDto) {
    return this.queries.listGrid(query);
  }

  @Get('options')
  @ApiOperation(automationsOperation('listOptions'))
  @ApiOkResponse({ type: AutomationOptionDto, isArray: true })
  listOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listOptions(ownerUserId);
  }

  @Get('runnable/options')
  @ApiOperation(automationsOperation('listRunnableOptions'))
  @ApiOkResponse({ type: RunnableAutomationOptionDto, isArray: true })
  listRunnableOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listRunnableOptions(ownerUserId);
  }

  @Post()
  @ApiOperation(automationsOperation('create'))
  @ApiCreatedResponse({ type: AutomationDto })
  create(@Body() dto: CreateAutomationDto) {
    return this.automations.create(dto);
  }
}
