import { Inject, Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { AndroidAppsPersistenceModule } from '../../android-apps/persistence/android-apps-persistence.module';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { DockerMaintenanceContainersController } from './controllers/docker-maintenance-containers.controller';
import { registerDockerTerminalWebSocket } from './controllers/docker-terminal-websocket';
import { DockerMaintenanceContainerQueryService } from './services/docker-maintenance-container-query.service';
import { DockerMaintenanceContainerCommandService } from './services/docker-maintenance-container-command.service';
import { DockerTerminalAuthorizationService } from './services/docker-terminal-authorization.service';
import { DockerTerminalSessionService } from './services/docker-terminal-session.service';

@Module({
  imports: [
    DockerModule,
    AndroidAppsPersistenceModule,
    AndroidAppsModule,
    FeatureFlagsModule,
    RawRoutesModule,
  ],
  controllers: [DockerMaintenanceContainersController],
  providers: [
    DockerMaintenanceContainerQueryService,
    DockerMaintenanceContainerCommandService,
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
