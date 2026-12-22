import { Inject, Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { BrowserEventStreamService } from './browser-event-stream.service';
import { BrowserEventsController } from './browser-events.controller';
import { BROWSER_FEEDS, type BrowserFeed } from './contracts/browser-feed.port';
import { CHANGE_BUS } from './contracts/change-bus.port';
import { InProcessChangeBus } from './in-process-change-bus';

/** The live stream of a browser tab. Import it from a module that adds a feed to `BROWSER_FEEDS` or publishes to `CHANGE_BUS`. */
@Module({
  imports: [FeatureFlagsModule, RawRoutesModule],
  controllers: [BrowserEventsController],
  providers: [
    BrowserEventStreamService,
    { provide: BROWSER_FEEDS, useFactory: (): BrowserFeed[] => [] },
    { provide: CHANGE_BUS, useClass: InProcessChangeBus },
  ],
  exports: [BROWSER_FEEDS, CHANGE_BUS],
})
export class BrowserEventsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    stream: BrowserEventStreamService,
  ) {
    routes.push((fastify) => stream.register(fastify));
  }
}
