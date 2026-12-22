import { Inject, Module } from '@nestjs/common';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { AutomationsPersistenceModule } from '../persistence/automations-persistence.module';
import { AutomationRunEventBus } from './automation-run-event-bus.service';
import { AutomationRunEventStreamService } from './automation-run-event-stream.service';

@Module({
  imports: [AutomationsPersistenceModule, RawRoutesModule],
  providers: [AutomationRunEventBus, AutomationRunEventStreamService],
  exports: [AutomationRunEventBus, AutomationRunEventStreamService],
})
export class AutomationEventsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    stream: AutomationRunEventStreamService,
  ) {
    routes.push((fastify) => stream.register(fastify));
  }
}
