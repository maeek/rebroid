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
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  DisplayCommandResultDto,
  DisplayActionDto,
  DisplayKeyboardDto,
  DisplayTouchDto,
  DisplayWebrtcAnswerDto,
  DisplayWebrtcOfferDto,
} from "./display.dto";
import { DisplayControlService } from "./display-control.service";
import { DisplayViewerAccessService } from "./display-viewer-access.service";
import { DisplayWebrtcService } from "./display-webrtc.service";
import { z } from "zod";

const clipboardRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["read", "copy"]) }),
  z.strictObject({
    action: z.enum(["write", "paste"]),
    text: z.string().max(64 * 1024),
  }),
]);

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
  @ApiBody({ type: DisplayActionDto })
  @ApiOkResponse({ type: DisplayCommandResultDto })
  async action(
    @Param("id") id: string,
    @Body() body: DisplayActionDto,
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
  @ApiOkResponse({ type: DisplayCommandResultDto })
  async clipboard(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    const input = clipboardRequest.safeParse(body);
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
  @ApiBody({ type: DisplayWebrtcOfferDto })
  @ApiOkResponse({ type: DisplayWebrtcAnswerDto })
  async publicWebrtcOffer(
    @Param("id") id: string,
    @Body() body: DisplayWebrtcOfferDto,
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
  @ApiBody({ type: DisplayKeyboardDto })
  @ApiOkResponse({ type: DisplayCommandResultDto })
  async keyboard(
    @Param("id") id: string,
    @Body() body: DisplayKeyboardDto,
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
  @ApiBody({ type: DisplayTouchDto })
  @ApiOkResponse({ type: DisplayCommandResultDto })
  async touch(
    @Param("id") id: string,
    @Body() body: DisplayTouchDto,
    @Req() request: { headers: IncomingHttpHeaders },
  ) {
    await this.access.admit(id, request.headers);
    return {
      ok: true,
      ...(await this.controls.execute(id, { ...body, type: "touch" })),
    };
  }
}
