import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { sidecarSecretHeader } from "@rebroid/core/access/headers";
import { deviceUserStoragePathIssue } from "@rebroid/core/android/device-storage";
import { z } from "zod";
import { SidecarAuthGuard } from "../shared/sidecar-auth.guard";
import { AdbService } from "./adb.service";
import {
  adbClipboardSchema,
  adbClipboardResultSchema,
  adbFileSchema,
  adbFileExistsResultSchema,
  adbInputTextSchema,
  adbKeySchema,
  adbListFilesResultSchema,
  adbLogcatSchema,
  adbPullFileResultSchema,
  adbPushFileSchema,
  adbRotateDisplaySchema,
  adbScreenshotSchema,
  adbShellSchema,
  adbShellResultSchema,
  adbSwipeSchema,
  adbTapSchema,
  adbUiDumpSchema,
  adbUiTextSchema,
  adbUiTextResultSchema,
  type AdbClipboard,
  type AdbFile,
  type AdbInputText,
  type AdbKey,
  type AdbPushFile,
  type AdbRotateDisplay,
  type AdbShell,
  type AdbSwipe,
  type AdbTap,
  type AdbUiTextResult,
} from "./adb.schemas";
import { AdbTextService } from "./adb-text.service";
import { DeviceClipboard } from "./device-clipboard";

const userStoragePath = (path: unknown) => {
  if (typeof path !== "string")
    throw new BadRequestException("Path is required.");
  const issue = deviceUserStoragePathIssue(path);
  if (issue) throw new BadRequestException(issue);
  return path;
};

const clampTail = (value: string | undefined) => {
  const parsed = Number(value ?? 300);
  if (!Number.isFinite(parsed)) {
    return 300;
  }

  return Math.max(1, Math.min(Math.trunc(parsed), 2000));
};

async function whileClientConnected<T>(
  reply: FastifyReply,
  operation: (signal: AbortSignal) => Promise<T>,
) {
  const disconnected = new AbortController();
  const abort = () => disconnected.abort();
  reply.raw.once("close", abort);
  if (reply.raw.destroyed) abort();
  try {
    return await operation(disconnected.signal);
  } finally {
    reply.raw.off("close", abort);
  }
}

@UseGuards(SidecarAuthGuard)
@Controller("rebroid/adb/:udid")
@ApiTags("adb")
@ApiHeader({
  name: sidecarSecretHeader,
  required: false,
  description: "Required when sidecar shared-secret auth is configured.",
})
@ApiParam({
  name: "udid",
  description: "ADB serial or host:port target reachable from the sidecar.",
})
export class AdbController {
  constructor(
    private readonly adb: AdbService,
    private readonly text: AdbTextService,
    private readonly clipboard: DeviceClipboard,
  ) {}

  @Get("clipboard")
  @ApiOperation({ summary: "Read Android clipboard text." })
  @ApiOkResponse({ standardSchema: adbClipboardResultSchema })
  getClipboard(
    @Param("udid") udid: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return whileClientConnected(reply, (signal) =>
      this.clipboard.read(udid, signal),
    );
  }

  @Put("clipboard")
  @ApiOperation({ summary: "Set Android clipboard text." })
  @ApiOkResponse({ standardSchema: adbClipboardResultSchema })
  setClipboard(
    @Param("udid") udid: string,
    @Body({ schema: adbClipboardSchema }) body: AdbClipboard,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return whileClientConnected(reply, (signal) =>
      this.clipboard.write(udid, body.text ?? "", signal),
    );
  }

  @Get("logcat")
  @ApiOperation({ summary: "Read recent Android logcat output through ADB." })
  @ApiQuery({ name: "tail", required: false, example: 300 })
  @ApiOkResponse({ standardSchema: adbLogcatSchema })
  async logcat(
    @Param("udid") udid: string,
    @Res({ passthrough: true }) reply: FastifyReply,
    @Query("tail") tail?: string,
  ) {
    const output = await whileClientConnected(reply, async (signal) => {
      try {
        return (
          await this.adb.logcat(udid, clampTail(tail), {
            signal,
            timeoutMs: 7_000,
            maxOutputBytes: 256 * 1024,
          })
        ).stdout;
      } catch (error) {
        if (!(error instanceof PayloadTooLargeException)) throw error;
        return "The ADB log tail exceeds the byte limit. Request fewer lines.";
      }
    });
    return {
      source: "adb" as const,
      collectedAt: new Date().toISOString(),
      output,
    };
  }

  @Get("screenshot")
  @ApiOperation({ summary: "Capture a PNG screenshot through ADB." })
  @ApiOkResponse({ standardSchema: adbScreenshotSchema })
  async screenshot(@Param("udid") udid: string) {
    const image = await this.adb.screencapPng(udid);
    return {
      mimeType: "image/png",
      dataUrl: `data:image/png;base64,${image.toString("base64")}`,
      capturedAt: new Date().toISOString(),
    };
  }

  @Post("tap")
  @ApiOkResponse({ type: Object })
  async tap(
    @Param("udid") udid: string,
    @Body({ schema: adbTapSchema }) body: AdbTap,
  ) {
    await this.adb.tap(udid, Number(body.x), Number(body.y));
    return { executed: true };
  }

  @Post("swipe")
  @ApiOkResponse({ type: Object })
  async swipe(
    @Param("udid") udid: string,
    @Body({ schema: adbSwipeSchema }) body: AdbSwipe,
  ) {
    await this.adb.swipe(udid, body);
    return { executed: true };
  }

  @Post("input-text")
  @ApiOkResponse({ type: Object })
  async inputText(
    @Param("udid") udid: string,
    @Body({ schema: adbInputTextSchema }) body: AdbInputText,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await whileClientConnected(reply, (signal) =>
      this.adb.inputText(udid, body.text ?? "", signal),
    );
    return { executed: true };
  }

  @Post("key")
  @ApiOkResponse({ type: Object })
  async key(
    @Param("udid") udid: string,
    @Body({ schema: adbKeySchema }) body: AdbKey,
  ) {
    await this.adb.keyEvent(udid, body.key ?? "");
    return { executed: true };
  }

  @Post("rotate-display")
  @ApiOkResponse({ type: Object })
  async rotateDisplay(
    @Param("udid") udid: string,
    @Body({ schema: adbRotateDisplaySchema }) body: AdbRotateDisplay,
  ) {
    await this.adb.rotateDisplayTo(udid, body.orientation);
    return { executed: true };
  }

  @Post("shell")
  @ApiOkResponse({ standardSchema: adbShellResultSchema })
  shell(
    @Param("udid") udid: string,
    @Body({ schema: adbShellSchema }) body: AdbShell,
  ) {
    return this.adb.shellCommand(
      udid,
      body.command ?? "",
      Math.max(1, Math.min(Number(body.timeoutMs ?? 15_000), 120_000)),
    );
  }

  @Get("ui-dump")
  @ApiOkResponse({ standardSchema: adbUiDumpSchema })
  async uiDump(@Param("udid") udid: string) {
    return {
      ...(await this.adb.dumpUi(udid)),
      dumpedAt: new Date().toISOString(),
    };
  }

  @Post("ui-text")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: adbUiTextResultSchema })
  async uiText(
    @Param("udid") udid: string,
    @Body({ schema: adbUiTextSchema }) body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AdbUiTextResult> {
    const result = adbUiTextSchema.safeParse(body);
    if (!result.success)
      throw new BadRequestException("Invalid UI text request.");
    return whileClientConnected(reply, (signal) =>
      this.text.poll(udid, result.data, signal),
    );
  }

  @Delete("ui-text/:operationId")
  @HttpCode(204)
  @ApiParam({ name: "operationId", format: "uuid" })
  @ApiNoContentResponse()
  cancelUiText(
    @Param("udid") udid: string,
    @Param("operationId") operationId: string,
  ) {
    if (!z.uuid().safeParse(operationId).success) {
      throw new BadRequestException("Invalid UI text operation ID.");
    }
    this.text.cancel(udid, operationId);
  }

  @Put("files")
  @ApiOkResponse({ type: Object })
  async pushFile(
    @Param("udid") udid: string,
    @Body({ schema: adbPushFileSchema }) body: AdbPushFile,
  ) {
    await this.adb.pushFileContent(
      udid,
      userStoragePath(body.path),
      body.contentBase64 ?? "",
    );
    return { pushed: true };
  }

  @Get("files")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ standardSchema: adbPullFileResultSchema })
  pullFile(@Param("udid") udid: string, @Query("path") path: string) {
    return this.adb.pullFileContent(udid, userStoragePath(path));
  }

  @Delete("files")
  @ApiOkResponse({ type: Object })
  async deleteFile(
    @Param("udid") udid: string,
    @Body({ schema: adbFileSchema }) body: AdbFile,
  ) {
    await this.adb.deleteFile(udid, userStoragePath(body.path));
    return { deleted: true };
  }

  @Get("files/exists")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ standardSchema: adbFileExistsResultSchema })
  async fileExists(@Param("udid") udid: string, @Query("path") path: string) {
    return { exists: await this.adb.fileExists(udid, userStoragePath(path)) };
  }

  @Get("files/list")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ standardSchema: adbListFilesResultSchema })
  async listFiles(@Param("udid") udid: string, @Query("path") path: string) {
    return { files: await this.adb.listFiles(udid, userStoragePath(path)) };
  }
}
