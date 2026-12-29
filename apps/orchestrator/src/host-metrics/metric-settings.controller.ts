import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  metricSettingsStateSchema,
  updateMetricSettingsSchema,
  type MetricSettings,
  type MetricSettingsState,
} from '@rebroid/core/contracts/metrics';
import { MetricSettingsService } from './metric-settings.service';

@ApiTags('platform-hosts')
@Controller('platform/metric-settings')
export class MetricSettingsController {
  constructor(private readonly settings: MetricSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Read how hosts and containers are measured, and for how long.',
  })
  @ApiOkResponse({ standardSchema: metricSettingsStateSchema })
  read(): MetricSettingsState {
    return this.settings.state();
  }

  @Put()
  @ApiOperation({
    summary:
      'Change how hosts and containers are measured. What is older than the new time to keep is deleted.',
  })
  @ApiOkResponse({ standardSchema: metricSettingsStateSchema })
  update(
    @Body({ schema: updateMetricSettingsSchema }) dto: MetricSettings,
  ): Promise<MetricSettingsState> {
    return this.settings.update(dto);
  }
}
