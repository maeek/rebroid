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

/** The live stream of a browser tab. Import it from a module that adds a feed to `BROWSER_FEEDS`. */
@Module({
  imports: [FeatureFlagsModule, RawRoutesModule],
  controllers: [BrowserEventsController],
  providers: [
    BrowserEventStreamService,
    { provide: BROWSER_FEEDS, useFactory: (): BrowserFeed[] => [] },
  ],
  exports: [BROWSER_FEEDS],
})
export class BrowserEventsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    stream: BrowserEventStreamService,
  ) {
    routes.push((fastify) => stream.register(fastify));
  }
}
