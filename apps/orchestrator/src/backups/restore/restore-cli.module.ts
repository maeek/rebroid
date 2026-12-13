import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../config/app-config.module';
import { DockerOfflineRestoreModule } from '../../docker/docker.module';
import { RestoreStager } from './restore-stager';

/**
 * What `rebroid-app restore` needs: configuration and the Docker volume and
 * image capabilities. No database, HTTP server or background work.
 */
@Module({
  imports: [AppConfigModule, DockerOfflineRestoreModule],
  providers: [RestoreStager],
})
export class RestoreCliModule {}
