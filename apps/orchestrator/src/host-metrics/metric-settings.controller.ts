import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  updateMetricSettingsSchema,
  type MetricSettings,
  type MetricSettingsState,
} from '@rebroid/core/contracts/metrics';
import { MetricSettingsService } from './metric-settings.service';

@Controller('platform/metric-settings')
export class MetricSettingsController {
  constructor(private readonly settings: MetricSettingsService) {}

  @Get()
  read(): MetricSettingsState {
    return this.settings.state();
  }

  /**
   * Change how hosts and containers are measured. What is older than the new
   * time to keep is deleted.
   */
  @Put()
  update(
    @Body({ schema: updateMetricSettingsSchema }) dto: MetricSettings,
  ): Promise<MetricSettingsState> {
    return this.settings.update(dto);
  }
}
