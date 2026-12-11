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
  ApiBody,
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
  AdbClipboardDto,
  AdbClipboardResultDto,
  AdbFileDto,
  AdbFileExistsResultDto,
  AdbInputTextDto,
  AdbKeyDto,
  AdbListFilesResultDto,
  AdbLogcatDto,
  AdbPullFileResultDto,
  AdbPushFileDto,
  AdbRotateDisplayDto,
  AdbScreenshotDto,
  AdbShellDto,
  AdbShellResultDto,
  AdbSwipeDto,
  AdbTapDto,
  AdbTapTextDto,
  AdbTapTextResultDto,
  AdbUiDumpDto,
  AdbUiTextDto,
  AdbUiTextResultDto,
} from "./adb.dto";
import { AdbTextService } from "./adb-text.service";

const uiTextSchema = z.strictObject({
  text: z
    .string()
    .min(1)
    .max(500)
    .refine((text) => text.trim().length > 0),
  match: z.enum(["exact", "contains"]),
  operation: z.enum(["wait", "tap"]),
  timeoutMs: z.number().int().min(1).max(120_000),
  intervalMs: z.number().int().min(250).max(10_000),
  operationId: z.uuid().optional(),
});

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
  ) {}

  @Get("clipboard")
  @ApiOperation({ summary: "Read Android clipboard text through ADB." })
  @ApiOkResponse({ type: AdbClipboardResultDto })
  getClipboard(@Param("udid") udid: string) {
    return this.adb.getClipboard(udid);
  }

  @Put("clipboard")
  @ApiOperation({ summary: "Set Android clipboard text through ADB." })
  @ApiBody({ type: AdbClipboardDto })
  @ApiOkResponse({ type: AdbClipboardResultDto })
  setClipboard(@Param("udid") udid: string, @Body() body: AdbClipboardDto) {
    return this.adb.setClipboard(udid, body.text ?? "");
  }

  @Get("logcat")
  @ApiOperation({ summary: "Read recent Android logcat output through ADB." })
  @ApiQuery({ name: "tail", required: false, example: 300 })
  @ApiOkResponse({ type: AdbLogcatDto })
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
  @ApiOkResponse({ type: AdbScreenshotDto })
  async screenshot(@Param("udid") udid: string) {
    const image = await this.adb.screencapPng(udid);
    return {
      mimeType: "image/png",
      dataUrl: `data:image/png;base64,${image.toString("base64")}`,
      capturedAt: new Date().toISOString(),
    };
  }

  @Post("tap")
  @ApiBody({ type: AdbTapDto })
  @ApiOkResponse({ type: Object })
  async tap(@Param("udid") udid: string, @Body() body: AdbTapDto) {
    await this.adb.tap(udid, Number(body.x), Number(body.y));
    return { executed: true };
  }

  @Post("swipe")
  @ApiBody({ type: AdbSwipeDto })
  @ApiOkResponse({ type: Object })
  async swipe(@Param("udid") udid: string, @Body() body: AdbSwipeDto) {
    await this.adb.swipe(udid, body);
    return { executed: true };
  }

  @Post("input-text")
  @ApiBody({ type: AdbInputTextDto })
  @ApiOkResponse({ type: Object })
  async inputText(
    @Param("udid") udid: string,
    @Body() body: AdbInputTextDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await whileClientConnected(reply, (signal) =>
      this.adb.inputText(udid, body.text ?? "", signal),
    );
    return { executed: true };
  }

  @Post("key")
  @ApiBody({ type: AdbKeyDto })
  @ApiOkResponse({ type: Object })
  async key(@Param("udid") udid: string, @Body() body: AdbKeyDto) {
    await this.adb.keyEvent(udid, body.key ?? "");
    return { executed: true };
  }

  @Post("rotate-display")
  @ApiBody({ type: AdbRotateDisplayDto })
  @ApiOkResponse({ type: Object })
  async rotateDisplay(
    @Param("udid") udid: string,
    @Body() body: AdbRotateDisplayDto,
  ) {
    await this.adb.rotateDisplayTo(udid, body.orientation);
    return { executed: true };
  }

  @Post("shell")
  @ApiBody({ type: AdbShellDto })
  @ApiOkResponse({ type: AdbShellResultDto })
  shell(@Param("udid") udid: string, @Body() body: AdbShellDto) {
    return this.adb.shellCommand(
      udid,
      body.command ?? "",
      Math.max(1, Math.min(Number(body.timeoutMs ?? 15_000), 120_000)),
    );
  }

  @Get("ui-dump")
  @ApiOkResponse({ type: AdbUiDumpDto })
  async uiDump(@Param("udid") udid: string) {
    return {
      ...(await this.adb.dumpUi(udid)),
      dumpedAt: new Date().toISOString(),
    };
  }

  @Post("tap-text")
  @ApiBody({ type: AdbTapTextDto })
  @ApiOkResponse({ type: AdbTapTextResultDto })
  tapText(@Param("udid") udid: string, @Body() body: AdbTapTextDto) {
    return this.text.tapOnce(udid, body.text ?? "");
  }

  @Post("ui-text")
  @HttpCode(200)
  @ApiBody({ type: AdbUiTextDto })
  @ApiOkResponse({ type: AdbUiTextResultDto })
  async uiText(
    @Param("udid") udid: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AdbUiTextResultDto> {
    const result = uiTextSchema.safeParse(body);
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
  @ApiBody({ type: AdbPushFileDto })
  @ApiOkResponse({ type: Object })
  async pushFile(@Param("udid") udid: string, @Body() body: AdbPushFileDto) {
    await this.adb.pushFileContent(
      udid,
      userStoragePath(body.path),
      body.contentBase64 ?? "",
    );
    return { pushed: true };
  }

  @Get("files")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ type: AdbPullFileResultDto })
  pullFile(@Param("udid") udid: string, @Query("path") path: string) {
    return this.adb.pullFileContent(udid, userStoragePath(path));
  }

  @Delete("files")
  @ApiBody({ type: AdbFileDto })
  @ApiOkResponse({ type: Object })
  async deleteFile(@Param("udid") udid: string, @Body() body: AdbFileDto) {
    await this.adb.deleteFile(udid, userStoragePath(body.path));
    return { deleted: true };
  }

  @Get("files/exists")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ type: AdbFileExistsResultDto })
  async fileExists(@Param("udid") udid: string, @Query("path") path: string) {
    return { exists: await this.adb.fileExists(udid, userStoragePath(path)) };
  }

  @Get("files/list")
  @ApiQuery({ name: "path", required: true })
  @ApiOkResponse({ type: AdbListFilesResultDto })
  async listFiles(@Param("udid") udid: string, @Query("path") path: string) {
    return { files: await this.adb.listFiles(udid, userStoragePath(path)) };
  }
}
