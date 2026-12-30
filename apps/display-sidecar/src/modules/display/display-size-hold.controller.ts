import {
  Controller,
  Delete,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from "@nestjs/swagger";
import { SidecarAuthGuard } from "../shared/sidecar-auth.guard";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { DisplaySizeService } from "./display-size.service";
import { displaySizeHoldSchema } from "./display.schemas";

@ApiTags("adb")
@ApiSecurity("sidecar-secret")
@UseGuards(SidecarAuthGuard)
@Controller("rebroid/adb/:udid/display-size-holds/:holdId")
export class DisplaySizeHoldController {
  constructor(
    private readonly sizes: DisplaySizeService,
    private readonly config: SidecarConfigService,
  ) {}

  @Put()
  @ApiOperation({
    summary:
      "Keep a device at its configured size while a workflow uses it. Renew the hold every minute.",
  })
  @ApiOkResponse({ standardSchema: displaySizeHoldSchema })
  async hold(
    @Param("udid") udid: string,
    @Param("holdId", ParseUUIDPipe) holdId: string,
  ) {
    if (this.config.externalAdbEnabled)
      throw new NotFoundException("External devices keep their own size.");
    await this.sizes.hold(udid, holdId);
    return { held: true };
  }

  @Delete()
  @ApiOperation({
    summary: "Let viewers fit the device to their windows again.",
  })
  @ApiOkResponse({ standardSchema: displaySizeHoldSchema })
  async release(
    @Param("udid") udid: string,
    @Param("holdId", ParseUUIDPipe) holdId: string,
  ) {
    await this.sizes.releaseHold(udid, holdId);
    return { held: false };
  }
}
