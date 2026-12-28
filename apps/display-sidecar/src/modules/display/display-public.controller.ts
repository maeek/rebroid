import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { IncomingHttpHeaders } from "node:http";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  displayActionSchema,
  displayCommandResultSchema,
  displayKeyboardSchema,
  displayTouchSchema,
  displayWebrtcAnswerSchema,
  displayWebrtcOfferSchema,
  type DisplayAction,
  type DisplayWebrtcOffer,
  clipboardRequestSchema,
} from "./display.schemas";
import type {
  KeyboardControlPayload,
  TouchControlPayload,
} from "../shared/display-control.types";
import { DisplayControlService } from "./display-control.service";
import { DisplayViewerAccessService } from "./display-viewer-access.service";
import { DisplayWebrtcService } from "./display-webrtc.service";

@ApiTags("display-public")
@Controller("rebroid/display/public/sessions/:id")
export class DisplayPublicController {
  constructor(
    private readonly access: DisplayViewerAccessService,
    private readonly controls: DisplayControlService,
    private readonly webrtc: DisplayWebrtcService,
  ) {}

  @Post("actions")
  @ApiOperation({
    summary: "Execute an action for the signed-in owner of a display session.",
  })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayCommandResultSchema })
  async action(
    @Param("id") id: string,
    @Body({ schema: displayActionSchema }) body: DisplayAction,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    return {
      ok: true,
      ...(await this.controls.execute(id, {
        type: "action",
        command: body.command,
      })),
    };
  }

  @Post("clipboard")
  @HttpCode(200)
  @ApiOperation({
    summary: "Read or write clipboard text on the authorized live display.",
  })
  @ApiOkResponse({ standardSchema: displayCommandResultSchema })
  async clipboard(
    @Param("id") id: string,
    @Body({ schema: clipboardRequestSchema }) body: unknown,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    const input = clipboardRequestSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException("Invalid clipboard request.");
    if (!("text" in input.data)) {
      await this.controls.requestClipboard(id, input.data.action === "copy");
      return { ok: true, executed: true, transport: "stream-control" as const };
    }
    return {
      ok: true,
      ...(await this.controls.execute(id, {
        type: "clipboard",
        text: input.data.text,
        paste: input.data.action === "paste",
      })),
    };
  }

  @Post("webrtc/offer")
  @ApiOperation({
    summary:
      "Create a WebRTC answer for the signed-in owner of a display session.",
  })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayWebrtcAnswerSchema })
  async publicWebrtcOffer(
    @Param("id") id: string,
    @Body({ schema: displayWebrtcOfferSchema }) body: DisplayWebrtcOffer,
    @Req() request: { headers: IncomingHttpHeaders },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const abandoned = new AbortController();
    const response = reply.raw;
    const cleanup = () => {
      response.off("finish", cleanup);
      response.off("close", onClose);
    };
    const onClose = () => {
      cleanup();
      if (!response.writableFinished) abandoned.abort();
    };
    response.once("finish", cleanup);
    response.once("close", onClose);
    if (response.destroyed) onClose();

    const { consumerAttemptId, canControl, ...answer } =
      await this.webrtc.createAnswer({
        sessionId: id,
        headers: request.headers,
        signal: abandoned.signal,
        sdp: body.sdp,
        bitrate: body.bitrate,
        maxFps: body.maxFps,
        maxSize: body.maxSize,
        iFrameInterval: body.iFrameInterval,
        audio: body.audio === true,
      });
    if (consumerAttemptId)
      reply.header("x-rebroid-webrtc-attempt", consumerAttemptId);
    if (canControl === false) reply.header("x-rebroid-viewer-control", "0");
    return answer;
  }

  @Post("keyboard")
  @ApiOperation({
    summary:
      "Send a keyboard event for the signed-in owner of a display session.",
  })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayCommandResultSchema })
  async keyboard(
    @Param("id") id: string,
    @Body({ schema: displayKeyboardSchema }) body: KeyboardControlPayload,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    return {
      ok: true,
      ...(await this.controls.execute(id, { ...body, type: "keyboard" })),
    };
  }

  @Post("touch")
  @ApiOperation({
    summary: "Send a touch event for the signed-in owner of a display session.",
  })
  @ApiParam({ name: "id", description: "Display session id." })
  @ApiOkResponse({ standardSchema: displayCommandResultSchema })
  async touch(
    @Param("id") id: string,
    @Body({ schema: displayTouchSchema }) body: TouchControlPayload,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    return {
      ok: true,
      ...(await this.controls.execute(id, { ...body, type: "touch" })),
    };
  }
}
