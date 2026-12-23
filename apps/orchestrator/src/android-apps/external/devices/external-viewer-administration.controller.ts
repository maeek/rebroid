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
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  externalAdminSessionSchema,
  externalViewerRevocationSchema,
  revokeExternalViewersSchema,
  type ExternalAdminSession,
} from '@rebroid/core/contracts/external-devices';
import { z } from 'zod';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ApiCheckedBody } from './external-android-device.dto';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

function presentSession(
  session: Awaited<ReturnType<ExternalAdbBrokerClient['releaseViewer']>>,
  deviceName: string | null,
): ExternalAdminSession {
  return {
    id: session.id,
    provider: 'external',
    applicationId: session.appId ?? null,
    ownerUserId: session.ownerUserId ?? null,
    deviceName,
    status: session.status,
    createdAt: session.createdAt,
    lastActivityAt: session.lastActivityAt,
    expiresAt: session.expiresAt,
    capabilities: session.capabilities,
  };
}

@ApiTags('external-devices')
@RequiresFeature('feature.android')
@Controller('devices/external/viewer-sessions')
export class ExternalViewerAdministrationController {
  constructor(
    private readonly broker: ExternalAdbBrokerClient,
    private readonly devices: ExternalAndroidDevicesService,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: z.array(externalAdminSessionSchema) })
  async list() {
    if (!this.broker.enabled) return [];
    const [{ items }, devices] = await Promise.all([
      this.broker.listViewers(),
      this.devices.list({ userId: 'casting', administrator: true }),
    ]);
    const names = new Map(devices.map((device) => [device.id, device.name]));
    return items.map((item) =>
      presentSession(item, names.get(item.appId ?? '') ?? null),
    );
  }

  @Delete(':id')
  @ApiOkResponse({ standardSchema: externalAdminSessionSchema })
  async release(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ExternalAdminSession> {
    return presentSession(await this.broker.releaseViewer(id), null);
  }

  /** Not behind the feature flag: a revocation must finish while Android is off. */
  @RequiresFeature()
  @Post('revoke')
  @HttpCode(200)
  @ApiCheckedBody(revokeExternalViewersSchema)
  @ApiOkResponse({ standardSchema: externalViewerRevocationSchema })
  revoke(@Body() body: unknown) {
    const input = revokeExternalViewersSchema.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Viewer owners are required.');
    return this.broker.enabled
      ? this.broker.revokeViewers(input.data.ownerUserIds)
      : { released: 0 };
  }
}
