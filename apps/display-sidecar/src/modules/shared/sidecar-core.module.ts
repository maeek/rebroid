import { Global, Module } from "@nestjs/common";
import { SidecarAuthGuard } from "./sidecar-auth.guard";
import { SidecarConfigService } from "./sidecar-config.service";
import { SidecarFeatureController } from "./sidecar-feature.controller";
import { SidecarFeatureService } from "./sidecar-feature.service";
import { SidecarLogLevelService } from "./sidecar-log-level.service";

@Global()
@Module({
  controllers: [SidecarFeatureController],
  providers: [
    SidecarAuthGuard,
    SidecarConfigService,
    SidecarFeatureService,
    SidecarLogLevelService,
  ],
  exports: [
    SidecarAuthGuard,
    SidecarConfigService,
    SidecarFeatureService,
    SidecarLogLevelService,
  ],
})
export class SidecarCoreModule {}
