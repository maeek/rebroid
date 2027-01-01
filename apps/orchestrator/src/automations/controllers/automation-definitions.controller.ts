import type { RequestSource } from '@rebroid/core/access/headers';
import {
  automationsGridQuerySchema,
  createAutomationSchema,
  type AutomationsGridQuery,
  type CreateAutomation,
} from '@rebroid/core/contracts/automations';
import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { AskedBy } from '../../common/request-source.decorator';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationsQueryService } from '../services/automations-query.service';
import { AutomationsService } from '../services/automations.service';

/** The owner's stored workflows as a collection. One workflow lives in AutomationWorkflowController. */
@RequiresFeature('feature.workflows')
@Controller('automations')
export class AutomationDefinitionsController {
  constructor(
    private readonly queries: AutomationsQueryService,
    private readonly automations: AutomationsService,
  ) {}

  @Get('grid')
  listGrid(
    @Query({ schema: automationsGridQuerySchema }) query: AutomationsGridQuery,
  ) {
    return this.queries.listGrid(query);
  }

  @Get('options')
  listOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listOptions(ownerUserId);
  }

  @Get('runnable/options')
  listRunnableOptions(@Query('ownerUserId') ownerUserId: string) {
    return this.queries.listRunnableOptions(ownerUserId);
  }

  @Post()
  create(
    @Body({ schema: createAutomationSchema }) dto: CreateAutomation,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.automations.create(dto, askedBy);
  }
}
