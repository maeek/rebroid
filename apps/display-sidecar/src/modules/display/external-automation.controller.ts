import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  InternalServerErrorException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from "@nestjs/swagger";
import {
  externalApkUpload,
  externalOperationLimitMs,
  type ExternalAutomationOperation,
} from "@rebroid/core/android/android-device";
import {
  activityExtraMaxLength,
  activityExtraNamePattern,
  activityNamePattern,
  deviceLinkIssue,
  deviceLinkMaxLength,
  startDeviceActivity,
} from "@rebroid/core/android/device-activity";
import {
  androidPackageNamePattern,
  deviceShellCommandMaxLength,
  deviceShellCommandMaxMs,
} from "@rebroid/core/android/device-command";
import {
  deviceLogLevels,
  deviceLogMaxLines,
  deviceLogMaxMinutes,
  readDeviceLog,
} from "@rebroid/core/android/device-log";
import {
  changeDevicePackage,
  devicePackageChanges,
  installRefusalReason,
  listDevicePackages,
} from "@rebroid/core/android/device-packages";
import {
  deviceFilePathMaxLength,
  deviceFilePushMaxLength,
  deviceUserStoragePathIssue,
} from "@rebroid/core/android/device-storage";
import { viewerCommands } from "@rebroid/core/android/viewer-control";
import type { FastifyReply, FastifyRequest } from "fastify";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { AdbService } from "../adb/adb.service";
import { DeviceClipboard } from "../adb/device-clipboard";
import { runAttachmentRequest } from "../external-adb/attachment-request-signal";
import { ExternalAdbAttachments } from "../external-adb/external-adb-attachments";
import { SidecarAuthGuard } from "../shared/sidecar-auth.guard";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { externalApkInstallSchema } from "./display.schemas";

const coordinate = z.number().int().min(0).max(16384);
const packageName = z.string().max(255).regex(androidPackageNamePattern);
const timeoutMs = z.int().min(1).max(deviceShellCommandMaxMs);
/** A program takes no NUL in its arguments. */
const withoutNul = (value: string) => !value.includes("\0");
const filePath = z
  .string()
  .min(1)
  .max(deviceFilePathMaxLength)
  .refine((path) => withoutNul(path) && !deviceUserStoragePathIssue(path));
const automationOperation = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("tap"), x: coordinate, y: coordinate }),
  z.strictObject({
    operation: z.literal("swipe"),
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    durationMs: z.number().int().min(0).max(5000),
  }),
  z.strictObject({
    operation: z.enum(["text", "writeClipboard"]),
    text: z.string().max(64 * 1024),
  }),
  z.strictObject({
    operation: z.literal("key"),
    key: z.string().regex(/^[A-Za-z0-9_]{1,80}$/),
  }),
  z.strictObject({
    operation: z.literal("launch"),
    packageName: z
      .string()
      .max(200)
      .regex(/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/),
  }),
  z.strictObject({
    operation: z.literal("viewer"),
    command: z.enum(viewerCommands).exclude(["rotate"]),
  }),
  z.strictObject({
    operation: z.literal("readLog"),
    packageName: packageName.or(z.literal("")),
    level: z.enum(deviceLogLevels),
    lines: z.int().min(1).max(deviceLogMaxLines),
    sinceMinutes: z.int().min(0).max(deviceLogMaxMinutes),
  }),
  z.strictObject({
    operation: z.literal("startActivity"),
    request: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("link"),
        url: z
          .string()
          .max(deviceLinkMaxLength)
          .refine((url) => !deviceLinkIssue(url)),
        packageName: packageName.or(z.literal("")),
      }),
      z.strictObject({
        kind: z.literal("activity"),
        packageName,
        activity: z.string().max(255).regex(activityNamePattern),
        extras: z.record(
          z.string().regex(activityExtraNamePattern),
          z.string().max(activityExtraMaxLength),
        ),
      }),
    ]),
  }),
  z.strictObject({
    operation: z.literal("listPackages"),
    includeSystem: z.boolean(),
    timeoutMs,
  }),
  z.strictObject({
    operation: z.literal("changePackage"),
    change: z.enum(devicePackageChanges),
    packageName,
    timeoutMs,
  }),
  z.strictObject({
    operation: z.literal("shell"),
    command: z
      .string()
      .min(1)
      .max(deviceShellCommandMaxLength)
      .refine(withoutNul),
    timeoutMs,
  }),
  z.strictObject({
    operation: z.literal("pushFile"),
    path: filePath,
    contentBase64: z.string().max(deviceFilePushMaxLength),
  }),
  z.strictObject({
    operation: z.enum(["pullFile", "deleteFile", "fileExists", "listFiles"]),
    path: filePath,
  }),
  z.strictObject({ operation: z.enum(["readClipboard", "dumpUi"]) }),
]) satisfies z.ZodType<ExternalAutomationOperation>;

/** The code tells this apart from an operation that an earlier broker does not know. */
const invalidOperation = () =>
  new BadRequestException({
    code: "external_operation_invalid",
    message: "Unsupported external Android operation.",
  });

@ApiTags("external-adb")
@ApiSecurity("sidecar-secret")
@UseGuards(SidecarAuthGuard)
@Controller(
  "rebroid/external-adb/devices/:id/attachments/:attachmentId/automation",
)
export class ExternalAutomationController {
  constructor(
    private readonly attachments: ExternalAdbAttachments,
    private readonly adb: AdbService,
    private readonly clipboard: DeviceClipboard,
    private readonly config: SidecarConfigService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: "Execute a typed operation on an external attachment.",
  })
  execute(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attachmentId", ParseUUIDPipe) attachmentId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const target = this.requireAttachment(id, attachmentId);
    const input = automationOperation.safeParse(body);
    if (!input.success) throw invalidOperation();
    return runAttachmentRequest(
      reply.raw,
      target.signal,
      (signal) => this.dispatch(attachmentId, input.data, signal),
      externalOperationLimitMs(input.data),
    );
  }

  @Post("apk")
  @HttpCode(200)
  @ApiOperation({ summary: "Install an APK on an external attachment." })
  @ApiConsumes(externalApkUpload.contentType)
  @ApiBody({ schema: { type: "string", format: "binary" } })
  @ApiQuery({ name: "timeoutMs", required: true, type: Number })
  @ApiOkResponse({ standardSchema: externalApkInstallSchema })
  installApk(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attachmentId", ParseUUIDPipe) attachmentId: string,
    @Query("timeoutMs") limit: string,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<z.output<typeof externalApkInstallSchema>> {
    const target = this.requireAttachment(id, attachmentId);
    const budget = z.coerce
      .number()
      .int()
      .min(1)
      .max(externalApkUpload.maxMs)
      .safeParse(limit);
    // HTTP ends the body at its declared length, so nothing larger arrives.
    const size = Number(request.headers["content-length"]);
    const { body } = request;
    if (
      !budget.success ||
      !(body instanceof Readable) ||
      !(size > 0 && size <= externalApkUpload.maxBytes)
    )
      throw invalidOperation();
    const ends = Date.now() + budget.data;
    return runAttachmentRequest(
      reply.raw,
      target.signal,
      (signal) => this.installUpload(attachmentId, body, ends, signal),
      externalOperationLimitMs({ timeoutMs: budget.data }),
    );
  }

  private requireAttachment(id: string, attachmentId: string) {
    if (!this.config.externalAdbEnabled || !this.config.hasSharedSecret)
      throw new NotFoundException();
    return this.attachments.requireVerified(attachmentId, id);
  }

  private async installUpload(
    id: string,
    upload: Readable,
    ends: number,
    signal: AbortSignal,
  ) {
    const directory = await mkdtemp(join(tmpdir(), "rebroid-apk-"));
    try {
      const file = join(directory, "app.apk");
      await pipeline(upload, createWriteStream(file), { signal });
      const { stdout, stderr } = await this.adb.installApk(
        id,
        file,
        Math.max(1, ends - Date.now()),
        signal,
      );
      if (/^Success\b/m.test(stdout)) return { installed: true, reason: null };
      const output = `${stdout}\n${stderr}`;
      const reason = installRefusalReason(output);
      if (reason || output.includes("Failure ["))
        return { installed: false, reason };
      // Without a word from Android, the connection was lost on the way.
      throw new InternalServerErrorException({
        code: "adb_interrupted",
        message: "adb command did not confirm the installation.",
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async dispatch(
    id: string,
    operation: z.infer<typeof automationOperation>,
    signal: AbortSignal,
  ) {
    const run = (command: string) =>
      this.adb.shellCommand(id, command, 6_000, signal);
    /** Several commands of one operation share its time. */
    const ends =
      Date.now() + ("timeoutMs" in operation ? operation.timeoutMs : 0);
    const runUntilEnd = (command: string) =>
      this.adb.shellCommand(
        id,
        command,
        Math.max(1, ends - Date.now()),
        signal,
      );
    switch (operation.operation) {
      case "listPackages":
        return listDevicePackages(runUntilEnd, operation);
      case "changePackage":
        return changeDevicePackage(
          runUntilEnd,
          operation.change,
          operation.packageName,
        );
      case "shell":
        return runUntilEnd(operation.command);
      case "pushFile":
        await this.adb.pushFileContent(
          id,
          operation.path,
          operation.contentBase64,
        );
        return { pushed: true };
      case "pullFile":
        return this.adb.pullFileContent(id, operation.path);
      case "deleteFile":
        await this.adb.deleteFile(id, operation.path);
        return { deleted: true };
      case "fileExists":
        return { exists: await this.adb.fileExists(id, operation.path) };
      case "listFiles":
        return { files: await this.adb.listFiles(id, operation.path) };
      case "readLog":
        return readDeviceLog(run, operation);
      case "startActivity":
        return startDeviceActivity(run, operation.request);
      case "readClipboard":
        return this.clipboard.read(id, signal);
      case "writeClipboard":
        return this.clipboard.write(id, operation.text, signal);
      case "dumpUi": {
        const result = await this.adb.dumpUi(id, signal);
        return result.status === "available"
          ? { status: result.status, xml: result.xml }
          : { status: result.status };
      }
      case "launch": {
        const installed = await this.adb.shellResult(
          id,
          ["pm", "path", operation.packageName],
          2_500,
          signal,
        );
        if (installed.exitCode !== 0 || !installed.stdout.includes("package:"))
          return { installed: false, launched: false };
        const launched = await this.adb.shellResult(
          id,
          [
            "monkey",
            "-p",
            operation.packageName,
            "-c",
            "android.intent.category.LAUNCHER",
            "1",
          ],
          4_000,
          signal,
        );
        return {
          installed: true,
          launched:
            launched.exitCode === 0 &&
            /Events injected:\s*1\b/.test(launched.stdout),
        };
      }
      case "tap":
        await this.adb.tap(id, operation.x, operation.y, signal);
        break;
      case "swipe":
        await this.adb.swipe(id, operation);
        break;
      case "text":
        await this.adb.inputText(id, operation.text, signal);
        break;
      case "key":
        await this.adb.keyEvent(id, operation.key);
        break;
      case "viewer":
        await this.adb.viewerAction(id, operation.command);
        break;
    }
    return { executed: true };
  }
}
