import {
  systemResourceCapacitySchema,
  systemResourcesSchema,
  type SystemResourceCapacity,
  type SystemResources,
} from '@rebroid/core/contracts/system-resources';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SystemResourcesService } from './system-resources.service';

@ApiTags('platform-system-resources')
@Controller('platform/system-resources')
export class SystemResourcesController {
  constructor(private readonly resources: SystemResourcesService) {}

  @Get('capacity')
  @ApiOkResponse({ standardSchema: systemResourceCapacitySchema })
  getCapacity(): Promise<SystemResourceCapacity> {
    return this.resources.getCapacity();
  }

  @Get()
  @ApiOkResponse({ standardSchema: systemResourcesSchema })
  getUsage(): Promise<SystemResources> {
    return this.resources.getUsage();
  }
}
