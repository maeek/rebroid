import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { ViewerCommand } from "@rebroid/core/android/viewer-control";
import { AdbService } from "../adb/adb.service";
import { DeviceClipboard } from "../adb/device-clipboard";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { VIEWER_CONTROL_COMMANDS } from "../scrcpy/scrcpy-control-codec";
import { ScrcpyControlDispatchError } from "../scrcpy/scrcpy-control-dispatch-error";
import { DisplaySessionService } from "./display-session.service";
import type { DisplayActionAcknowledgment } from "./display.schemas";
import { DisplaySizeService } from "./display-size.service";
import { validateDisplayControl } from "./display-control-validation";
import type { DisplayControlRequest, DisplaySession } from "./display.types";

@Injectable()
export class DisplayControlService {
  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly adb: AdbService,
    private readonly scrcpy: ScrcpyService,
    private readonly clipboard: DeviceClipboard,
    @Optional() private readonly config?: SidecarConfigService,
    @Optional() private readonly sizes?: DisplaySizeService,
  ) {}

  async executeAction(
    sessionId: string,
    command: string | undefined,
  ): Promise<DisplayActionAcknowledgment> {
    const result = await this.execute(sessionId, { type: "action", command });
    if (!result.command) {
      throw new InternalServerErrorException(
        "Display action acknowledgment was incomplete.",
      );
    }
    return {
      ok: true,
      command: result.command,
      executed: result.executed,
      transport: result.transport,
    };
  }

  async requestClipboard(sessionId: string, copySelection = false) {
    const session = this.sessions.get(sessionId);
    this.sessions.assertCapability(session, "clipboard");
    if (copySelection) this.sessions.assertCapability(session, "control");
    if (!(await this.scrcpy.requestClipboard(sessionId, copySelection))) {
      throw new ConflictException(
        "The live clipboard connection is unavailable.",
      );
    }
    this.sessions.touch(sessionId);
  }

  async execute(
    sessionId: string,
    request: DisplayControlRequest,
    connection?: AbortSignal,
  ) {
    request = validateDisplayControl(request);
    const session = this.sessions.get(sessionId);
    this.sessions.assertCapability(
      session,
      request.type === "clipboard" ? "clipboard" : "control",
    );

    try {
      const result = await this.route(session, request, connection);
      this.sessions.touch(sessionId);
      return result;
    } catch (error) {
      if (error instanceof ScrcpyControlDispatchError) {
        throw new ConflictException({
          statusCode: 409,
          code: error.code,
          message: error.message,
        });
      }
      if (
        error instanceof BadRequestException ||
        error instanceof ConflictException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      throw new InternalServerErrorException({
        statusCode: 500,
        code: "execution_failed",
        message: "The display control could not be executed.",
      });
    }
  }

  private async route(
    session: DisplaySession,
    request: DisplayControlRequest,
    connection?: AbortSignal,
  ) {
    const { id: sessionId, udid } = session;
    if (request.type === "action") {
      if (
        !request.command ||
        !VIEWER_CONTROL_COMMANDS.has(request.command as ViewerCommand)
      ) {
        throw new BadRequestException({
          statusCode: 400,
          code: "invalid_control",
          message: "The display action is invalid.",
        });
      }
      const command = request.command as ViewerCommand;
      if (
        !this.config?.externalAdbEnabled &&
        session.surfaceKind === "main" &&
        this.scrcpy.shouldWaitForStreamControl(sessionId) &&
        !this.scrcpy.hasActiveControl(sessionId)
      ) {
        // Toolbar actions can use ADB when the capture is rebuilding its control socket.
        await this.adb.viewerAction(udid, command);
        return { command, executed: true as const, transport: "adb" as const };
      }
      return this.withFallback(
        session,
        this.scrcpy.sendViewerAction(sessionId, command),
        () => this.adb.viewerAction(udid, command),
        command,
      );
    }
    if (request.type === "keyboard") {
      return this.withFallback(
        session,
        this.scrcpy.sendKeyboardEvent(sessionId, request),
        () => this.adb.keyboardEvent(udid, request),
      );
    }
    if (request.type === "touch") {
      if (
        request.action === "pointer" &&
        request.pointerId !== undefined &&
        !connection
      ) {
        throw new BadRequestException(
          "Live contacts require a viewer connection.",
        );
      }
      return this.withFallback(
        session,
        request.action === "pointer" && connection
          ? this.scrcpy.sendLivePointer(sessionId, request, connection)
          : this.scrcpy.sendTouchEvent(sessionId, request),
        () => {
          if (request.action === "pointer") {
            throw new ConflictException({
              statusCode: 409,
              code: "control_reconnecting",
              message: "Live pointer controls are unavailable.",
            });
          }
          return this.adb.touchEvent(udid, request);
        },
      );
    }
    if (request.type === "scroll") {
      if (!(await this.scrcpy.sendScrollEvent(sessionId, request))) {
        throw new ConflictException({
          code: "control_reconnecting",
          message: "Live scrolling is unavailable.",
        });
      }
      return {
        command: undefined,
        executed: true as const,
        transport: "stream-control" as const,
      };
    }
    if (request.type === "display-size") {
      if (!connection || !this.sizes) {
        throw new BadRequestException(
          "Fitting the display requires a viewer connection.",
        );
      }
      await this.sizes.fit(session, request.area, connection);
      return {
        command: undefined,
        executed: true as const,
        transport: session.newDisplay
          ? ("stream-control" as const)
          : ("adb" as const),
      };
    }
    if (request.type !== "clipboard") {
      throw new BadRequestException("Invalid viewer control type.");
    }
    if (request.paste) {
      this.sessions.assertCapability(session, "control");
      if (
        !(await this.scrcpy.sendClipboard(sessionId, request.text ?? "", true))
      ) {
        throw new ConflictException(
          "The live paste connection is unavailable.",
        );
      }
      return {
        command: undefined,
        executed: true as const,
        transport: "stream-control" as const,
      };
    }
    return this.withFallback(
      session,
      this.scrcpy.sendClipboard(sessionId, request.text ?? ""),
      async () => {
        if (!(await this.clipboard.write(udid, request.text ?? "")).supported)
          throw new ConflictException("The device clipboard is unavailable.");
      },
    );
  }

  private async withFallback(
    session: DisplaySession,
    handledByStream: boolean | Promise<boolean>,
    executeAdb: () => Promise<unknown>,
    command?: ViewerCommand,
  ) {
    if (await handledByStream) {
      return {
        command,
        executed: true as const,
        transport: "stream-control" as const,
      };
    }
    this.sessions.get(session.id);
    if (
      this.config?.externalAdbEnabled ||
      session.surfaceKind === "virtual" ||
      this.scrcpy.shouldWaitForStreamControl(session.id)
    ) {
      throw new ConflictException({
        statusCode: 409,
        code: "control_reconnecting",
        message: "Live controls are reconnecting. Try again in a moment.",
      });
    }
    await executeAdb();
    return { command, executed: true as const, transport: "adb" as const };
  }
}
