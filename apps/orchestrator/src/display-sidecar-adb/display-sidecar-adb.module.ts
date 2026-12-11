import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { ADB_TARGET_PREPARATION } from './contracts/adb-target-preparation.port';
import { DisplaySidecarAdbTargetService } from './services/display-sidecar-adb-target.service';

@Module({
  imports: [DockerModule],
  providers: [
    DisplaySidecarAdbTargetService,
    {
      provide: ADB_TARGET_PREPARATION,
      useExisting: DisplaySidecarAdbTargetService,
    },
  ],
  exports: [ADB_TARGET_PREPARATION],
})
export class DisplaySidecarAdbModule {}
