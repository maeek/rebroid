import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { browserCredentials } from '../browser-access/browser-credentials';
import { registerSessionWebSocket } from '../console-sessions/session-websocket';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HostAgentsModule } from '../host-agents/host-agents.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { SavedSignInsModule } from '../saved-sign-ins/saved-sign-ins.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SettingsModule } from '../settings/settings.module';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { ZonesModule } from '../zones/zones.module';
import { RemoteDesktopAccountsController } from './controllers/remote-desktop-accounts.controller';
import { RemoteDesktopFilesController } from './controllers/remote-desktop-files.controller';
import { RemoteDesktopSettingsController } from './controllers/remote-desktop-settings.controller';
import { RemoteDesktopsController } from './controllers/remote-desktops.controller';
import { RemoteDesktopIdentities } from './desktops/remote-desktop-identities';
import { RemoteDesktopsService } from './desktops/remote-desktops.service';
import { RemoteHostsService } from './hosts/remote-hosts.service';
import { RemoteDesktop } from './persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from './persistence/remote-desktops.repository';
import { RemoteDesktopFeatureShutdownService } from './platform/remote-desktop-feature-shutdown.service';
import { RemoteDesktopAccessClient } from './sessions/remote-desktop-access.client';
import { RemoteDesktopMetrics } from './sessions/remote-desktop-metrics';
import { remoteDesktopSessionsPath } from './sessions/remote-desktop-session';
import { RemoteDesktopSessionsService } from './sessions/remote-desktop-sessions.service';

/** Computers that Rebroid only connects to (ADR-0012), behind `feature.remote-desktops`. */
@Module({
  imports: [
    FeatureFlagsModule,
    HostAgentsModule,
    MetricsModule,
    RawRoutesModule,
    SavedSignInsModule,
    SettingsModule,
    SetupStateModule,
    StreamRelayModule,
    TypeOrmModule.forFeature([RemoteDesktop]),
    ZonesModule,
  ],
  controllers: [
    RemoteDesktopFilesController,
    RemoteDesktopSettingsController,
    RemoteDesktopsController,
    RemoteDesktopAccountsController,
  ],
  providers: [
    RemoteDesktopsRepository,
    RemoteDesktopIdentities,
    RemoteHostsService,
    RemoteDesktopsService,
    RemoteDesktopAccessClient,
    RemoteDesktopMetrics,
    RemoteDesktopSessionsService,
    RemoteDesktopFeatureShutdownService,
  ],
})
export class RemoteDesktopsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    @Inject(SETUP_STATE) setup: SetupState[],
    sessions: RemoteDesktopSessionsService,
    desktops: RemoteDesktopsRepository,
  ) {
    setup.push(async () => ({ 'remote desktop': await desktops.count() }));
    routes.push((fastify) =>
      registerSessionWebSocket(
        fastify,
        remoteDesktopSessionsPath,
        browserCredentials,
        sessions,
      ),
    );
  }
}
