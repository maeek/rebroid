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
import { ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  checkExternalTcpEndpointSchema,
  connectExternalDeviceSchema,
  externalDeviceAvailabilitySchema,
  externalDeviceSchema,
  externalDeviceTrustPolicySchema,
  externalTcpCheckSchema,
  externalTcpPolicySchema,
  externalUsbCandidateSchema,
  externalVerificationInstructionsSchema,
  forgetExternalDeviceTrustsSchema,
  forgottenExternalDeviceSchema,
  pairWirelessExternalDeviceSchema,
  registerExternalDeviceSchema,
  rememberExternalDeviceSchema,
  setExternalDeviceUnattendedConnectSchema,
  updateExternalDeviceTrustPolicySchema,
  updateExternalTcpPolicySchema,
  verifyExternalDeviceSchema,
  wirelessPairingResultSchema,
} from '@rebroid/core/contracts/external-devices';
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
  ApiCheckedBody,
  ExternalAndroidDeviceDto,
} from './external-android-device.dto';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import {
  externalDeviceActor,
  type ExternalDeviceActorHeaders,
} from './external-device-actor';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

const devicesSchema = z.array(externalDeviceSchema);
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
  @ApiOkResponse({ standardSchema: externalDeviceAvailabilitySchema })
  availability() {
    return this.devices.availability();
  }

  @Get()
  @ApiOkResponse({ standardSchema: devicesSchema })
  async list(@Headers() headers: ActorHeaders) {
    return (await this.devices.list(actorFrom(headers))).map(
      ExternalAndroidDeviceDto.fromEntity,
    );
  }

  @Get('usb-candidates')
  @ApiOkResponse({ standardSchema: z.array(externalUsbCandidateSchema) })
  candidates(@Headers() headers: ActorHeaders) {
    return this.devices.candidates(actorFrom(headers));
  }

  @Post('wireless-pair')
  @HttpCode(200)
  @ApiCheckedBody(pairWirelessExternalDeviceSchema)
  @ApiOkResponse({ standardSchema: wirelessPairingResultSchema })
  pairWireless(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    const input = pairWirelessExternalDeviceSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid wireless pairing request.');
    return this.devices.pairWireless(input.data, actorFrom(headers));
  }

  @Post('tcp-check')
  @HttpCode(200)
  @ApiCheckedBody(checkExternalTcpEndpointSchema)
  @ApiOkResponse({ standardSchema: externalTcpCheckSchema })
  checkTcp(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    const input = checkExternalTcpEndpointSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid connection target.');
    return this.devices.checkTcpEndpoint(
      input.data.endpoint,
      actorFrom(headers),
    );
  }

  @Get('tcp-policy')
  @ApiOkResponse({ standardSchema: externalTcpPolicySchema })
  readTcpPolicy(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return this.devices.readTcpPolicy();
  }

  @Put('tcp-policy')
  @ApiCheckedBody(updateExternalTcpPolicySchema)
  @ApiOkResponse({ standardSchema: externalTcpPolicySchema })
  updateTcpPolicy(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    const input = updateExternalTcpPolicySchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid allowed TCP endpoints.');
    return this.devices.updateTcpPolicy(
      input.data.revision,
      input.data.endpoints,
    );
  }

  @Get('trust-policy')
  @ApiOkResponse({ standardSchema: externalDeviceTrustPolicySchema })
  readTrustPolicy(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return this.devices.readTrustPolicy();
  }

  @Put('trust-policy')
  @ApiCheckedBody(updateExternalDeviceTrustPolicySchema)
  @ApiOkResponse({ standardSchema: externalDeviceTrustPolicySchema })
  updateTrustPolicy(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    const input = updateExternalDeviceTrustPolicySchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid remembered device policy.');
    return this.devices.updateTrustPolicy(input.data);
  }

  @Get('remembered')
  @ApiOkResponse({ standardSchema: devicesSchema })
  async listRemembered(@Headers() headers: ActorHeaders) {
    assertAdministrator(headers);
    return (await this.devices.listRemembered(actorFrom(headers))).map(
      ExternalAndroidDeviceDto.fromEntity,
    );
  }

  @Post('remembered/forget')
  @HttpCode(200)
  @ApiCheckedBody(forgetExternalDeviceTrustsSchema)
  @ApiOkResponse({ standardSchema: devicesSchema })
  async forgetRemembered(
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    assertAdministrator(headers);
    const input = forgetExternalDeviceTrustsSchema.safeParse(body);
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
  @ApiCheckedBody(registerExternalDeviceSchema)
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async register(@Body() body: unknown, @Headers() headers: ActorHeaders) {
    const input = registerExternalDeviceSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Invalid external device registration.');
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.register(input.data, actorFrom(headers)),
    );
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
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
  @ApiCheckedBody(connectExternalDeviceSchema, { required: false })
  @ApiOpenMachineQuota()
  @ApiHeader({ name: runtimeQuotaHeaders.maxSessionSeconds, required: false })
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async connect(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
    @Body() body: unknown,
    @OpenMachineQuota() maxOpenDevices?: number,
    @Headers(runtimeQuotaHeaders.maxSessionSeconds) maxSessionSeconds?: string,
  ) {
    const input = connectExternalDeviceSchema.safeParse(body ?? {});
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
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async refresh(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.refresh(id, actorFrom(headers)),
    );
  }

  @Get(':id/verification')
  @ApiOkResponse({ standardSchema: externalVerificationInstructionsSchema })
  instructions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('attemptId', ParseUUIDPipe) attemptId: string,
    @Headers() headers: ActorHeaders,
  ) {
    return this.devices.instructions(id, attemptId, actorFrom(headers));
  }

  @Post(':id/verify')
  @HttpCode(200)
  @ApiCheckedBody(verifyExternalDeviceSchema)
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = verifyExternalDeviceSchema.safeParse(body);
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
  @ApiCheckedBody(rememberExternalDeviceSchema)
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async remember(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = rememberExternalDeviceSchema.safeParse(body);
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
  @ApiCheckedBody(setExternalDeviceUnattendedConnectSchema)
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async setUnattendedConnect(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers() headers: ActorHeaders,
  ) {
    const input = setExternalDeviceUnattendedConnectSchema.safeParse(body);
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
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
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
  @ApiOkResponse({ standardSchema: externalDeviceSchema })
  async disconnect(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return ExternalAndroidDeviceDto.fromEntity(
      await this.devices.disconnect(id, actorFrom(headers)),
    );
  }

  @Delete(':id')
  @ApiOkResponse({ standardSchema: forgottenExternalDeviceSchema })
  forget(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: ActorHeaders,
  ) {
    return this.devices.forget(id, actorFrom(headers));
  }
}
