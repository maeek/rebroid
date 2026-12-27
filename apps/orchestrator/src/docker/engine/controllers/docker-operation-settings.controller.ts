import {
  dockerOperationLimitsSchema,
  type DockerOperationLimits,
} from '@rebroid/core/contracts/settings-forms';
import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { DockerOperationSettingsService } from '../services/docker-operation-settings.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('docker')
@RequiresFeature('feature.docker')
@Controller('platform/docker/operation-limits')
export class DockerOperationSettingsController {
  constructor(private readonly settings: DockerOperationSettingsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: dockerOperationLimitsSchema })
  getLimits() {
    return this.settings.getLimits();
  }

  @Put()
  @ApiOkResponse({ standardSchema: dockerOperationLimitsSchema })
  updateLimits(
    @Body({ schema: dockerOperationLimitsSchema })
    limits: DockerOperationLimits,
  ) {
    return this.settings.updateLimits(limits);
  }
}
