import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOkResponse, ApiSecurity, ApiTags } from "@nestjs/swagger";
import { isExternalWirelessPairing } from "@rebroid/core/android/android-device";
import { SidecarAuthGuard } from "../shared/sidecar-auth.guard";
import { ExternalAdbAttachments } from "./external-adb-attachments";
import {
  externalAdbCandidatesSchema,
  externalAdbConnectionSchema,
  externalAdbDetachedSchema,
  externalAdbInstructionsSchema,
  externalAdbSelectorSchema,
  externalAdbTcpCheckSchema,
  externalAdbTrustSchema,
  externalAdbUntrustSchema,
  wirelessPairingSchema,
  wirelessPairingResultSchema,
  connectSchema,
  tcpCheckSchema,
  verifySchema,
} from "./external-adb.schemas";

@ApiTags("external-adb")
@ApiSecurity("sidecar-secret")
@UseGuards(SidecarAuthGuard)
@Controller("rebroid/external-adb")
export class ExternalAdbController {
  constructor(private readonly attachments: ExternalAdbAttachments) {}

  @Get("candidates")
  @ApiOkResponse({ standardSchema: externalAdbCandidatesSchema })
  candidates() {
    return this.attachments.listCandidates();
  }

  @Get("candidates/:id")
  @ApiOkResponse({ standardSchema: externalAdbSelectorSchema })
  candidate(@Param("id", ParseUUIDPipe) id: string) {
    return this.attachments.resolveCandidate(id);
  }

  @Post("wireless-pair")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: wirelessPairingResultSchema })
  pairWireless(@Body({ schema: wirelessPairingSchema }) body: unknown) {
    if (!isExternalWirelessPairing(body))
      throw new BadRequestException("Invalid wireless pairing request.");
    return this.attachments.pairWireless(body);
  }

  @Post("tcp-check")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: externalAdbTcpCheckSchema })
  checkTcp(@Body({ schema: tcpCheckSchema }) body: unknown) {
    const input = tcpCheckSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException("Invalid connection target.");
    return this.attachments.checkTcpEndpoint(input.data.endpoint);
  }

  @Post("devices/:id/attempts/:attemptId")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: externalAdbConnectionSchema })
  connect(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body({ schema: connectSchema }) body: unknown,
  ) {
    const input = connectSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException("Invalid connection target.");
    return this.attachments.connect(
      id,
      attemptId,
      input.data.transport,
      input.data.selector,
    );
  }

  @Get("devices/:id/attempts/:attemptId")
  @ApiOkResponse({ standardSchema: externalAdbConnectionSchema })
  inspect(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.attachments.inspect(id, attemptId);
  }

  @Get("devices/:id/attempts/:attemptId/instructions")
  @ApiOkResponse({ standardSchema: externalAdbInstructionsSchema })
  instructions(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.attachments.instructions(id, attemptId);
  }

  @Post("devices/:id/attempts/:attemptId/verify")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: externalAdbConnectionSchema })
  verify(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body({ schema: verifySchema }) body: unknown,
  ) {
    const input = verifySchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException("Invalid verification proof.");
    return this.attachments.verify(
      id,
      attemptId,
      input.data.proof,
      input.data.code,
      input.data.trustDigest,
    );
  }

  @Post("devices/:id/attempts/:attemptId/trust")
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: externalAdbTrustSchema })
  trust(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.attachments.trust(id, attemptId);
  }

  @Delete("devices/:id/attempts/:attemptId/trust")
  @ApiOkResponse({ standardSchema: externalAdbUntrustSchema })
  untrust(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.attachments.untrust(id, attemptId);
  }

  @Delete("devices/:id/attempts/:attemptId")
  @ApiOkResponse({ standardSchema: externalAdbDetachedSchema })
  detach(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.attachments.detach(id, attemptId);
  }
}
