import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowserEventsModule } from '../browser-events/browser-events.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { AlertDestinationsService } from './alert-destinations.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertSourcesModule } from './alert-sources.module';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';
import { AlertDeliveryService } from './delivery/alert-delivery.service';
import {
  AlertDestinationRow,
  AlertMessageRow,
  AlertRow,
  AlertRuleRow,
} from './persistence/alert.entities';
import { AlertDestinationsRepository } from './persistence/alert-destinations.repository';
import { AlertsRepository } from './persistence/alerts.repository';

/** Tells administrators when something that another module watches goes wrong. */
@Module({
  imports: [
    AlertSourcesModule,
    BrowserEventsModule,
    SetupStateModule,
    TypeOrmModule.forFeature([
      AlertRow,
      AlertRuleRow,
      AlertDestinationRow,
      AlertMessageRow,
    ]),
  ],
  controllers: [AlertsController],
  providers: [
    AlertsRepository,
    AlertDestinationsRepository,
    AlertDeliveryService,
    AlertDestinationsService,
    AlertRulesService,
    AlertsService,
  ],
})
export class AlertsModule {
  constructor(
    @Inject(SETUP_STATE) setup: SetupState[],
    destinations: AlertDestinationsRepository,
  ) {
    setup.push(async () => ({
      'alert destination': await destinations.count(),
    }));
  }
}
