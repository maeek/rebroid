import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  externalDeviceVerificationProofs,
  isExternalDeviceTrustPolicy,
  isExternalWirelessPairing,
  isExternalAdbTcpEndpoint,
  isExternalAdbTcpAllowlistEntry,
  maxExternalAdbTcpEndpoints,
} from '@rebroid/core/android/android-device';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/machines/runtime-quota';
import { z } from 'zod';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../../open-machine-ledger/contracts/open-machine-quota.decorator';
import {
  ExternalAndroidDeviceDto,
  ExternalDeviceAvailabilityDto,
  ExternalDeviceCandidateDto,
  ExternalDeviceTcpCheckDto,
  ExternalDeviceTrustPolicyDto,
  ExternalDeviceVerificationInstructionsDto,
  ExternalTcpEndpointDto,
  WirelessPairingDto,
  WirelessPairingResultDto,
  ExternalTcpPolicyDto,
  ForgetExternalDeviceTrustsDto,
  ForgottenExternalDeviceDto,
  maxForgottenExternalDeviceTrusts,
  RegisterExternalAndroidDeviceDto,
  RememberExternalAndroidDeviceDto,
  VerifyExternalAndroidDeviceDto,
} from './external-android-device.dto';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import {
  externalDeviceActor,
  type ExternalDeviceActorHeaders,
} from './external-device-actor';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

const base = {
  name: z.string().trim().min(2).max(100),
};
const registration = z.discriminatedUnion('transport', [
  z.strictObject({
    ...base,
    transport: z.literal('tcp'),
    endpoint: z.string().max(21),
  }),
  z.strictObject({
    ...base,
    transport: z.literal('usb'),
    candidateId: z.uuid(),
  }),
]);
const verification = z.strictObject({
  attemptId: z.uuid(),
  proof: z.enum(externalDeviceVerificationProofs),
  code: z
    .string()
    .regex(/^[0-9]{6}$/)
    .optional(),
});
const remembering = z.strictObject({
  attachmentId: z.uuid(),
  unattendedConnect: z.boolean().optional(),
});
const tcpCheck = z.strictObject({ endpoint: z.string().max(21) });
const tcpPolicy = z.strictObject({
  revision: z
    .number()
    .int()
    .min(0)
    .max(Number.MAX_SAFE_INTEGER - 1),
  endpoints: z
    .array(z.string().max(21).refine(isExternalAdbTcpAllowlistEntry))
    .max(maxExternalAdbTcpEndpoints),
});
const trustsToForget = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(maxForgottenExternalDeviceTrusts),
});
type ActorHeaders = ExternalDeviceActorHeaders;
const actorFrom = externalDeviceActor;

function assertAdministrator(headers: ActorHeaders) {
  if (!actorFrom(headers).administrator)
    throw new ForbiddenException('Platform administrator required.');
}

@ApiTags('external-devices')
@ApiHeader({ name: 'x-rebroid-device-user', required: true })
@ApiHeader({ name: 'x-rebroid-device-admin', required: false })
@ApiHeader({ name: 'x-rebroid-device-enroll', required: false })
@ApiHeader({ name: 'x-rebroid-device-use', required: false })
@RequiresFeature('feature.android')
@Controller('devices/external')
export class ExternalAndroidDevicesController {
  constructor(private readonly devices: ExternalAndroidDevicesService) {}

  @Get('availability')
  @ApiOkResponse({ type: ExternalDeviceAvailabilityDto })
  availability() {
    return this.devices.availability();
  }

  @Get()
  @ApiOkResponse({ type: ExternalAndroidDeviceDto, isArray: true })
  async list(@Headers() headers: ActorHeaders) {
    return (await this.devices.list(actorFrom(headers))).map(
      ExternalAndroidDeviceDto.fromEntity,
    );
  }

  @Get('usb-candidates')
  @ApiOkResponse({ type: ExternalDeviceCandidateDto, isArray: true })
  candidates(@Headers() headers: ActorHeaders) {
    return this.devices.candidates(actorFrom(headers));
  }

  @Post('wireless-pair')
  @HttpCode(200)
  @ApiBody({ type: WirelessPairingDto })
  @ApiOkResponse({ type: WirelessPairingResultDto })
  pairWireless(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    if (!isExternalWirelessPairing(body))
      throw new BadRequestException('Invalid wireless pairing request.');
    return this.devices.pairWireless(body, actorFrom(headers));
  }

  @Post('tcp-check')
  @HttpCode(200)
  @ApiBody({ type: ExternalTcpEndpointDto })
  @ApiOkResponse({ type: ExternalDeviceTcpCheckDto })
  checkTcp(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    const input = tcpCheck.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid connection target.');
    return this.devices.checkTcpEndpoint(
      input.data.endpoint,
      actorFrom(headers),
    );
  }

  @Get('tcp-policy')
  @ApiOkResponse({ type: ExternalTcpPolicyDto })
  readTcpPolicy(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return this.devices.readTcpPolicy();
  }

  @Put('tcp-policy')
  @ApiBody({ type: ExternalTcpPolicyDto })
  @ApiOkResponse({ type: ExternalTcpPolicyDto })
  updateTcpPolicy(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    const input = tcpPolicy.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid allowed TCP endpoints.');
    return this.devices.updateTcpPolicy(
      input.data.revision,
      input.data.endpoints,
    );
  }

  @Get('trust-policy')
  @ApiOkResponse({ type: ExternalDeviceTrustPolicyDto })
  readTrustPolicy(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return this.devices.readTrustPolicy();
  }

  @Put('trust-policy')
  @ApiBody({ type: ExternalDeviceTrustPolicyDto })
  @ApiOkResponse({ type: ExternalDeviceTrustPolicyDto })
  updateTrustPolicy(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    if (!isExternalDeviceTrustPolicy(body))
      throw new BadRequestException('Invalid remembered device policy.');
    return this.devices.updateTrustPolicy(body);
  }

  @Get('remembered')
  @ApiOkResponse({ type: ExternalAndroidDeviceDto, isArray: true })
  async listRemembered(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return (await this.devices.listRemembered(actorFrom(headers))).map(
      ExternalAndroidDeviceDto.fromEntity,
    );
  }

  @Post('remembered/forget')
  @HttpCode(200)
  @ApiBody({ type: ForgetExternalDeviceTrustsDto })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto, isArray: true })
  async forgetRemembered(
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    assertAdministrator(headers);
    const input = trustsToForget.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid remembered devices to forget.');
    return (
      await this.devices.forgetTrustOfDevices(
        input.data.ids,
        actorFrom(headers),
      )
    ).map(ExternalAndroidDeviceDto.fromEntity);
  }

  @Post()
  @HttpCode(200)
  @ApiBody({ type: RegisterExternalAndroidDeviceDto })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async register(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    const input = registration.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid external device registration.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.register(input.data, actorFrom(headers)),
    );
  }

  @Get(':id')
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.get(id, actorFrom(headers)),
    );
  }

  @Post(':id/connect')
  @HttpCode(200)
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        endpoint: {
          type: 'string',
          description: 'Updated TCP connection address when reconnecting.',
        },
      },
    },
  })
  @ApiOpenMachineQuota()
  @ApiHeader({ name: runtimeQuotaHeaders.maxSessionSeconds, required: false })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async connect(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
    @Body() body: unknown,
    @OpenMachineQuota() maxOpenDevices?: number,
    @Headers(runtimeQuotaHeaders.maxSessionSeconds) maxSessionSeconds?: string,
  ) {
    const input = z
      .strictObject({
        endpoint: z.string().refine(isExternalAdbTcpEndpoint).optional(),
      })
      .safeParse(body ?? {});
    if (!input.success)
      throw new BadRequestException('Invalid TCP connection address.');
    const timeout = parseRuntimeQuotaHeader(maxSessionSeconds);
    if (timeout === null)
      throw new BadRequestException('Invalid session timeout.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.connect(
        id,
        actorFrom(headers),
        maxOpenDevices,
        timeout,
        input.data.endpoint,
      ),
    );
  }

  @Post(':id/refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async refresh(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.refresh(id, actorFrom(headers)),
    );
  }

  @Get(':id/verification')
  @ApiOkResponse({ type: ExternalDeviceVerificationInstructionsDto })
  instructions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('attemptId', ParseUUIDPipe) attemptId: string,
    @Headers() headers: ActorHeaders,
  ) {
    return this.devices.instructions(id, attemptId, actorFrom(headers));
  }

  @Post(':id/verify')
  @HttpCode(200)
  @ApiBody({ type: VerifyExternalAndroidDeviceDto })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = verification.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid verification request.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.verify(
        id,
        input.data.attemptId,
        input.data.proof,
        actorFrom(headers),
        input.data.code,
      ),
    );
  }

  @Post(':id/trust')
  @HttpCode(200)
  @ApiBody({ type: RememberExternalAndroidDeviceDto })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async remember(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = remembering.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid remembered device request.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.rememberAttachment(
        id,
        input.data.attachmentId,
        actorFrom(headers),
        input.data.unattendedConnect,
      ),
    );
  }

  @Put(':id/unattended-connect')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['enabled'],
      properties: { enabled: { type: 'boolean' } },
    },
  })
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async setUnattendedConnect(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = z.strictObject({ enabled: z.boolean() }).safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid workflow connection setting.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.setUnattendedConnect(
        id,
        actorFrom(headers),
        input.data.enabled,
      ),
    );
  }

  @Delete(':id/trust')
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async forgetTrust(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.forgetTrust(id, actorFrom(headers)),
    );
  }

  @Post(':id/disconnect')
  @HttpCode(200)
  @ApiOkResponse({ type: ExternalAndroidDeviceDto })
  async disconnect(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.disconnect(id, actorFrom(headers)),
    );
  }

  @Delete(':id')
  @ApiOkResponse({ type: ForgottenExternalDeviceDto })
  forget(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return this.devices.forget(id, actorFrom(headers));
  }
}
