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
  type AlertDestination,
  type AlertDestinations,
  type AlertRules,
  type Alerts,
  type OpenAlerts,
  type SaveAlertDestination,
  saveAlertDestinationSchema,
  type RequestAlertMessage,
  requestAlertMessageSchema,
  type SaveAlertRules,
  saveAlertRulesSchema,
} from '@rebroid/core/contracts/alerts';
import { AlertDestinationsService } from './alert-destinations.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertsService } from './alerts.service';

/** For administrators, which web checks. */
@Controller('platform/alerts')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly rules: AlertRulesService,
    private readonly destinations: AlertDestinationsService,
  ) {}

  @Get()
  list(): Promise<Alerts> {
    return this.alerts.list();
  }

  @Get('open')
  open(): Promise<OpenAlerts> {
    return this.alerts.open();
  }

  @Get('rules')
  listRules(): Promise<AlertRules> {
    return this.rules.list();
  }

  /**
   * Changes the rules in the request. Turning one off ends its open alerts at
   * the next look.
   */
  @Put('rules')
  saveRules(
    @Body({ schema: saveAlertRulesSchema }) dto: SaveAlertRules,
  ): Promise<AlertRules> {
    return this.rules.save(dto);
  }

  /** Where alerts are sent. Addresses and tokens are never answered. */
  @Get('destinations')
  listDestinations(): Promise<AlertDestinations> {
    return this.destinations.list();
  }

  /**
   * Adds a destination. 409 `alert_destination_limit_reached` at 20; 503
   * `alert_key_unavailable` without the keyring that seals its address.
   */
  @Post('destinations')
  createDestination(
    @Body({ schema: saveAlertDestinationSchema }) dto: SaveAlertDestination,
  ): Promise<AlertDestination> {
    return this.destinations.create(dto);
  }

  /** Changes a destination. Without a target the saved one stays. */
  @Put('destinations/:id')
  updateDestination(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveAlertDestinationSchema }) dto: SaveAlertDestination,
  ): Promise<AlertDestination> {
    return this.destinations.update(id, dto);
  }

  @Delete('destinations/:id')
  @HttpCode(204)
  removeDestination(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.destinations.remove(id);
  }

  /** Sends a test message. `problem` in the answer says how it went. */
  @Post('destinations/:id/test')
  @HttpCode(200)
  testDestination(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AlertDestination> {
    return this.destinations.test(id);
  }

  /**
   * Sends a message of an account. `problem` in the answer says how it went.
   * 404 for a destination that the account may not use, 409 for one that is
   * turned off.
   */
  @Post('destinations/:id/messages')
  @HttpCode(200)
  sendMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: requestAlertMessageSchema }) dto: RequestAlertMessage,
  ): Promise<AlertDestination> {
    return this.destinations.send(id, dto);
  }
}
