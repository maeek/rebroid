import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type AlertDestination,
  type AlertDestinations,
  alertDestinationSchema,
  alertDestinationsSchema,
  type AlertRules,
  alertRulesSchema,
  type Alerts,
  alertsSchema,
  type OpenAlerts,
  openAlertsSchema,
  type SaveAlertDestination,
  saveAlertDestinationSchema,
  type SaveAlertRules,
  saveAlertRulesSchema,
} from '@rebroid/core/contracts/alerts';
import { AlertDestinationsService } from './alert-destinations.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertsService } from './alerts.service';

/** For administrators, which web checks. */
@ApiTags('platform-alerts')
@Controller('platform/alerts')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly rules: AlertRulesService,
    private readonly destinations: AlertDestinationsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'The open alerts and those that ended lately.' })
  @ApiOkResponse({ standardSchema: alertsSchema })
  list(): Promise<Alerts> {
    return this.alerts.list();
  }

  @Get('open')
  @ApiOperation({ summary: 'The open alerts alone.' })
  @ApiOkResponse({ standardSchema: openAlertsSchema })
  open(): Promise<OpenAlerts> {
    return this.alerts.open();
  }

  @Get('rules')
  @ApiOperation({ summary: 'What is watched, and from when it is an alert.' })
  @ApiOkResponse({ standardSchema: alertRulesSchema })
  listRules(): Promise<AlertRules> {
    return this.rules.list();
  }

  @Put('rules')
  @ApiOperation({
    summary:
      'Changes the rules in the request. Turning one off ends its open alerts at the next look.',
  })
  @ApiOkResponse({ standardSchema: alertRulesSchema })
  saveRules(
    @Body({ schema: saveAlertRulesSchema }) dto: SaveAlertRules,
  ): Promise<AlertRules> {
    return this.rules.save(dto);
  }

  @Get('destinations')
  @ApiOperation({
    summary: 'Where alerts are sent. Addresses and tokens are never answered.',
  })
  @ApiOkResponse({ standardSchema: alertDestinationsSchema })
  listDestinations(): Promise<AlertDestinations> {
    return this.destinations.list();
  }

  @Post('destinations')
  @ApiOperation({
    summary:
      'Adds a destination. 409 `alert_destination_limit_reached` at 20; 503 `alert_key_unavailable` without the keyring that seals its address.',
  })
  @ApiCreatedResponse({ standardSchema: alertDestinationSchema })
  createDestination(
    @Body({ schema: saveAlertDestinationSchema }) dto: SaveAlertDestination,
  ): Promise<AlertDestination> {
    return this.destinations.create(dto);
  }

  @Put('destinations/:id')
  @ApiOperation({
    summary: 'Changes a destination. Without a target the saved one stays.',
  })
  @ApiOkResponse({ standardSchema: alertDestinationSchema })
  updateDestination(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveAlertDestinationSchema }) dto: SaveAlertDestination,
  ): Promise<AlertDestination> {
    return this.destinations.update(id, dto);
  }

  @Delete('destinations/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Removes a destination and what was still to be sent to it.',
  })
  @ApiNoContentResponse()
  removeDestination(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.destinations.remove(id);
  }

  @Post('destinations/:id/test')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Sends a test message. `problem` in the answer says how it went.',
  })
  @ApiOkResponse({ standardSchema: alertDestinationSchema })
  testDestination(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AlertDestination> {
    return this.destinations.test(id);
  }
}
