import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { SidecarAuthGuard } from "./sidecar-auth.guard";
import { displayFeatureSnapshotSchema } from "./sidecar-feature.schemas";
import {
  SidecarFeatureService,
  type SidecarFeatureSnapshot,
} from "./sidecar-feature.service";

@ApiTags("features")
@UseGuards(SidecarAuthGuard)
@Controller("rebroid/display/features")
export class SidecarFeatureController {
  constructor(private readonly features: SidecarFeatureService) {}

  @Get()
  @ApiOkResponse({ standardSchema: displayFeatureSnapshotSchema })
  getState() {
    return this.features.state();
  }

  @Put()
  @ApiOkResponse({ standardSchema: displayFeatureSnapshotSchema })
  update(
    @Body({ schema: displayFeatureSnapshotSchema })
    snapshot: SidecarFeatureSnapshot,
  ) {
    return this.features.apply(snapshot);
  }
}
