import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';

/** Where data is kept on Rebroid's own host. */
@Module({
  imports: [DockerModule, FeatureFlagsModule],
  controllers: [StorageController],
  providers: [StorageService],
})
export class StorageModule {}
