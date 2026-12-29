import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DockerModule } from '../../docker/docker.module';
import { AutomaticUpdateSettingsService } from './automatic-update-settings.service';
import { AutomaticUpdatesRepository } from './automatic-updates.repository';
import { ContainerAutomaticUpdate } from './container-automatic-update.entity';

/** What is stored about automatic updates. The pages of containers read and change it. */
@Module({
  imports: [DockerModule, TypeOrmModule.forFeature([ContainerAutomaticUpdate])],
  providers: [AutomaticUpdatesRepository, AutomaticUpdateSettingsService],
  exports: [AutomaticUpdatesRepository, AutomaticUpdateSettingsService],
})
export class AutomaticUpdateSettingsModule {}
