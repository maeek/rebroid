import { Inject, Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { ManagedRuntimesModule } from '../../docker/contracts/managed-runtimes.module';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { DockerMaintenanceMetricsModule } from '../metrics/docker-maintenance-metrics.module';
import { DockerContainerUpdatesController } from './controllers/docker-container-updates.controller';
import { DockerMaintenanceContainersController } from './controllers/docker-maintenance-containers.controller';
import { registerDockerTerminalWebSocket } from './controllers/docker-terminal-websocket';
import { DockerContainerUpdateService } from './services/docker-container-update.service';
import { DockerMaintenanceContainerQueryService } from './services/docker-maintenance-container-query.service';
import { DockerMaintenanceContainerCommandService } from './services/docker-maintenance-container-command.service';
import { DockerTerminalActivityService } from './services/docker-terminal-activity.service';
import { DockerTerminalAuthorizationService } from './services/docker-terminal-authorization.service';
import { DockerTerminalSessionService } from './services/docker-terminal-session.service';

@Module({
  imports: [
    DockerModule,
    DockerMaintenanceMetricsModule,
    ManagedRuntimesModule,
    AndroidAppsModule,
    FeatureFlagsModule,
    RawRoutesModule,
  ],
  controllers: [
    DockerMaintenanceContainersController,
    DockerContainerUpdatesController,
  ],
  providers: [
    DockerContainerUpdateService,
    DockerMaintenanceContainerQueryService,
    DockerMaintenanceContainerCommandService,
    DockerTerminalActivityService,
    DockerTerminalAuthorizationService,
    DockerTerminalSessionService,
  ],
})
export class DockerMaintenanceContainersModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    authorization: DockerTerminalAuthorizationService,
    sessions: DockerTerminalSessionService,
  ) {
    routes.push((fastify) =>
      registerDockerTerminalWebSocket(fastify, authorization, sessions),
    );
  }
}
