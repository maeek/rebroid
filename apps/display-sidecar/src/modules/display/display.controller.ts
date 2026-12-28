import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { sidecarSecretHeader } from "@rebroid/core/access/headers";
import { displaySessionSchema } from "@rebroid/core/contracts/android-runtime";
import { AdbService } from "../adb/adb.service";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { SidecarAuthGuard } from "../shared/sidecar-auth.guard";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import {
  createDisplaySessionSchema,
  createDisplaySurfaceSchema,
  displayActionAcknowledgmentSchema,
  displayActionSchema,
  displayClipboardSchema,
  displayClipboardResultSchema,
  displayHealthSchema,
  displaySessionInventorySchema,
  displaySessionRevocationSchema,
  displaySessionListSchema,
  displaySessionResponseSchema,
  revokeDisplaySessionsSchema,
  type CreateDisplaySession,
  type CreateDisplaySurface,
  type DisplayAction,
  type DisplayClipboard,
} from "./display.schemas";
import { DisplaySessionService } from "./display-session.service";
import { DisplayWebrtcService } from "./display-webrtc.service";
import { DisplayControlService } from "./display-control.service";
import { DisplayPrewarmService } from "./display-prewarm.service";

@Controller()
@ApiTags("display")
export class DisplayController {
  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly adb: AdbService,
    private readonly scrcpy: ScrcpyService,
    private readonly webrtc: DisplayWebrtcService,
    private readonly controls: DisplayControlService,
    private readonly features: SidecarFeatureService,
    private readonly prewarm: DisplayPrewarmService,
  ) {}

  @Get("rebroid/display/health")
  @ApiOperation({ summary: "Read display service health." })
  @ApiOkResponse({ standardSchema: displayHealthSchema })
  health() {
    return { ok: true, service: "rebroid-display" };
  }

  @UseGuards(SidecarAuthGuard)
  @Post("rebroid/display/sessions")
  @ApiOperation({
    summary:
      "Create or reuse an owner-scoped display session for an ADB target.",
  })
  @ApiHeader({
    name: sidecarSecretHeader,
    required: false,
    description: "Required when sidecar shared-secret auth is configured.",
  })
  @ApiOkResponse({ standardSchema: displaySessionResponseSchema })
  async createSession(
    @Body({ schema: createDisplaySessionSchema }) body: CreateDisplaySession,
  ) {
    await this.adb.ensureViewerConnected(body.udid);
    if (
      this.features.isExternalAdbEnabled() &&
      body.capabilities?.includes("audio")
    ) {
      const sdk = await this.adb
        .shell(body.udid, ["getprop", "ro.build.version.sdk"], 2_000)
        .then(
          ({ stdout }) => Number(stdout.trim()),
          () => 0,
        );
      // Android 11 capture can require a foreground UI. External viewers stay passive.
      if (!Number.isInteger(sdk) || sdk < 31) {
        body = {
          ...body,
          capabilities: body.capabilities.filter(
            (capability) => capability !== "audio",
          ),
        };
      }
    }
    const session = this.sessions.create(body);
    this.prewarm.start(session.id, body.prewarm);
    return { session };
  }

  @UseGuards(SidecarAuthGuard)
  @Get("rebroid/display/sessions/inventory")
  @ApiOperation({
    summary: "List display session metadata for administration.",
  })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiOkResponse({ standardSchema: displaySessionInventorySchema })
  listSessionInventory() {
    return { items: this.sessions.listInventory() };
  }

  @UseGuards(SidecarAuthGuard)
  @Post("rebroid/display/sessions/revoke")
  @HttpCode(200)
  @ApiOperation({
    summary: "Revoke display sessions owned by the supplied accounts.",
  })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiOkResponse({ standardSchema: displaySessionRevocationSchema })
  revokeSessions(@Body({ schema: revokeDisplaySessionsSchema }) body: unknown) {
    const result = revokeDisplaySessionsSchema.safeParse(body);
    if (!result.success) {
      throw new BadRequestException(
        "Supply a bounded list of valid owner IDs.",
      );
    }
    return {
      released: this.sessions.releaseForOwners(result.data.ownerUserIds),
    };
  }

  @UseGuards(SidecarAuthGuard)
  @Post("rebroid/display/sessions/:id/surfaces")
  @ApiOperation({
    summary: "Create or reuse one virtual display surface.",
  })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "id", description: "Parent display session id." })
  @ApiOkResponse({ standardSchema: displaySessionResponseSchema })
  createSessionSurface(
    @Param("id") id: string,
    @Body({ schema: createDisplaySurfaceSchema }) body: CreateDisplaySurface,
  ) {
    return { session: this.sessions.createVirtualSurface(id, body) };
  }

  @UseGuards(SidecarAuthGuard)
  @Delete(
    "rebroid/display/sessions/apps/:appId/runtimes/:runtimeId/surfaces/:surfaceId",
  )
  @ApiOperation({
    summary: "Release a virtual surface for a specific application runtime.",
  })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "appId", description: "Application id." })
  @ApiParam({ name: "runtimeId", description: "Current runtime container id." })
  @ApiParam({
    name: "surfaceId",
    description: "Display surface or session id.",
  })
  @ApiQuery({ name: "ownerUserId", required: false, type: String })
  @ApiOkResponse({ standardSchema: displaySessionSchema })
  releaseRuntimeSurface(
    @Param("appId") appId: string,
    @Param("runtimeId") runtimeId: string,
    @Param("surfaceId") surfaceId: string,
    @Query("ownerUserId") ownerUserId?: string,
  ) {
    const session = this.sessions.releaseRuntimeSurface(
      appId,
      runtimeId,
      surfaceId,
      ownerUserId,
    );
    try {
      this.webrtc.stopSession(session.id);
    } catch {
      // Surface release already succeeded. Cleanup is best-effort.
    }
    try {
      this.scrcpy.closeSession(session.id);
    } catch {
      // Surface release already succeeded. Cleanup is best-effort.
    }
    return session;
  }

  @UseGuards(SidecarAuthGuard)
  @Delete("rebroid/display/sessions/apps/:appId")
  @ApiOperation({ summary: "Release every display session for one app." })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "appId", description: "Application id." })
  @ApiOkResponse({ standardSchema: displaySessionListSchema })
  releaseAppSessions(@Param("appId") appId: string) {
    const items = this.sessions.releaseForApp(appId);
    for (const session of items) {
      this.webrtc.stopSession(session.id);
      this.scrcpy.closeSession(session.id);
    }
    return { items };
  }

  @UseGuards(SidecarAuthGuard)
  @Delete("rebroid/display/sessions/:id")
  @ApiOperation({ summary: "Release one display session." })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displaySessionSchema })
  releaseSession(@Param("id") id: string) {
    const session = this.sessions.release(id);
    this.webrtc.stopSession(id);
    this.scrcpy.closeSession(id);
    return session;
  }

  @UseGuards(SidecarAuthGuard)
  @Put("rebroid/display/sessions/:id/clipboard")
  @ApiOperation({ summary: "Set Android clipboard for a display session." })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayClipboardResultSchema })
  async setClipboard(
    @Param("id") id: string,
    @Body({ schema: displayClipboardSchema }) body: DisplayClipboard,
  ) {
    const result = await this.controls.execute(id, {
      type: "clipboard",
      text: body.text,
    });
    return {
      text: body.text ?? "",
      supported: true,
      session: this.sessions.getPublic(id),
      ...result,
    };
  }

  @UseGuards(SidecarAuthGuard)
  @Post("rebroid/display/sessions/:id/actions")
  @HttpCode(200)
  @ApiOperation({
    summary: "Execute a viewer control action for a display session.",
  })
  @ApiHeader({ name: sidecarSecretHeader, required: false })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayActionAcknowledgmentSchema })
  action(
    @Param("id") id: string,
    @Body({ schema: displayActionSchema }) body: DisplayAction,
  ) {
    return this.controls.executeAction(id, body?.command);
  }
}
