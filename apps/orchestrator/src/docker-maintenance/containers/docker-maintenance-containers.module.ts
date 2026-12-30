import { Inject, Module } from '@nestjs/common';
import { AndroidAppsModule } from '../../android-apps/android-apps.module';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../../raw-routes/raw-routes.module';
import { HostEnginesModule } from '../hosts/host-engines.module';
import { DockerMaintenanceMetricsModule } from '../metrics/docker-maintenance-metrics.module';
import { ImageRegistryModule } from '../registry/image-registry.module';
import { DockerContainerEditsController } from './controllers/docker-container-edits.controller';
import { DockerContainerUpdatesController } from './controllers/docker-container-updates.controller';
import { DockerMaintenanceContainersController } from './controllers/docker-maintenance-containers.controller';
import { registerDockerTerminalWebSocket } from './controllers/docker-terminal-websocket';
import { DockerContainerUpdateService } from './services/docker-container-update.service';
import { DockerTerminalActivityService } from './services/docker-terminal-activity.service';
import { DockerTerminalAuthorizationService } from './services/docker-terminal-authorization.service';
import { DockerTerminalSessionService } from './services/docker-terminal-session.service';
import { JobLogModule } from '../../job-log/job-log.module';

@Module({
  imports: [
    JobLogModule,
    AndroidAppsModule,
    DockerModule,
    DockerMaintenanceMetricsModule,
    HostEnginesModule,
    ImageRegistryModule,
    FeatureFlagsModule,
    RawRoutesModule,
  ],
  controllers: [
    DockerMaintenanceContainersController,
    DockerContainerUpdatesController,
    DockerContainerEditsController,
  ],
  providers: [
    DockerContainerUpdateService,
    DockerTerminalActivityService,
    DockerTerminalAuthorizationService,
    DockerTerminalSessionService,
  ],
  exports: [DockerContainerUpdateService],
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
