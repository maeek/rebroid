import {
  automationOptionSchema,
  automationSchema,
  automationsGridPageSchema,
  automationsGridQuerySchema,
  createAutomationSchema,
  runnableAutomationOptionSchema,
  type AutomationsGridQuery,
  type CreateAutomation,
} from '@rebroid/core/contracts/automations';
import { z } from 'zod';
import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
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

  @Get('grid')
  @ApiOperation(automationsOperation('listGrid'))
  @ApiOkResponse({ standardSchema: automationsGridPageSchema })
  listGrid(
    @Query({ schema: automationsGridQuerySchema }) query: AutomationsGridQuery,
  ) {
    return this.queries.listGrid(query);
  }

  @Get('options')
  @ApiOperation(automationsOperation('listOptions'))
  @ApiOkResponse({ standardSchema: z.array(automationOptionSchema) })
  listOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listOptions(ownerUserId);
  }

  @Get('runnable/options')
  @ApiOperation(automationsOperation('listRunnableOptions'))
  @ApiOkResponse({ standardSchema: z.array(runnableAutomationOptionSchema) })
  listRunnableOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listRunnableOptions(ownerUserId);
  }

  @Post()
  @ApiOperation(automationsOperation('create'))
  @ApiCreatedResponse({ standardSchema: automationSchema })
  create(@Body({ schema: createAutomationSchema }) dto: CreateAutomation) {
    return this.automations.create(dto);
  }
}
