import {
  type SystemResourceCapacity,
  type SystemResources,
} from '@rebroid/core/contracts/system-resources';
import { Controller, Get } from '@nestjs/common';
import { SystemResourcesService } from './system-resources.service';

@Controller('platform/system-resources')
export class SystemResourcesController {
  constructor(private readonly resources: SystemResourcesService) {}

  @Get('capacity')
  getCapacity(): Promise<SystemResourceCapacity> {
    return this.resources.getCapacity();
  }

  @Get()
  getUsage(): Promise<SystemResources> {
    return this.resources.getUsage();
  }
}
