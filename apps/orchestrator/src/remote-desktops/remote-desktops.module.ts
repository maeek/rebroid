import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { SavedSignInsModule } from '../saved-sign-ins/saved-sign-ins.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { REMOTE_DESKTOP_SETUP_STATE } from './contracts/remote-desktop-setup-state.port';
import { RemoteDesktopAccountsController } from './controllers/remote-desktop-accounts.controller';
import { RemoteDesktopFilesController } from './controllers/remote-desktop-files.controller';
import { RemoteDesktopsController } from './controllers/remote-desktops.controller';
import { RemoteDesktopIdentities } from './desktops/remote-desktop-identities';
import { RemoteDesktopsService } from './desktops/remote-desktops.service';
import { RemoteDesktop } from './persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from './persistence/remote-desktops.repository';
import { RemoteDesktopFeatureShutdownService } from './platform/remote-desktop-feature-shutdown.service';
import { RemoteDesktopAccessClient } from './sessions/remote-desktop-access.client';
import { RemoteDesktopMetrics } from './sessions/remote-desktop-metrics';
import { registerRemoteDesktopWebSocket } from './sessions/remote-desktop-session-websocket';
import { RemoteDesktopSessionsService } from './sessions/remote-desktop-sessions.service';

/** Computers that Rebroid only connects to (ADR-0012), behind `feature.remote-desktops`. */
@Module({
  imports: [
    FeatureFlagsModule,
    MetricsModule,
    RawRoutesModule,
    SavedSignInsModule,
    StreamRelayModule,
    TypeOrmModule.forFeature([RemoteDesktop]),
  ],
  controllers: [
    RemoteDesktopFilesController,
    RemoteDesktopsController,
    RemoteDesktopAccountsController,
  ],
  providers: [
    RemoteDesktopsRepository,
    {
      provide: REMOTE_DESKTOP_SETUP_STATE,
      useExisting: RemoteDesktopsRepository,
    },
    RemoteDesktopIdentities,
    RemoteDesktopsService,
    RemoteDesktopAccessClient,
    RemoteDesktopMetrics,
    RemoteDesktopSessionsService,
    RemoteDesktopFeatureShutdownService,
  ],
  exports: [REMOTE_DESKTOP_SETUP_STATE],
})
export class RemoteDesktopsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    sessions: RemoteDesktopSessionsService,
  ) {
    routes.push((fastify) => registerRemoteDesktopWebSocket(fastify, sessions));
  }
}
