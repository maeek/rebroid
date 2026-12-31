import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { type RuntimeSnapshot } from '@rebroid/core/contracts/android-runtime';
import { AndroidAppsRuntimeSnapshotService } from '../services/android-apps-runtime-snapshot.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

const ownerHeader = 'x-rebroid-snapshot-owner';

@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsRuntimeSnapshotController {
  constructor(private readonly snapshots: AndroidAppsRuntimeSnapshotService) {}

  @Get(':id/runtime/snapshot')
  async read(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(ownerHeader) owner: unknown,
    @Headers('if-none-match') ifNoneMatch: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<RuntimeSnapshot | undefined> {
    if (
      typeof owner !== 'string' ||
      !owner.trim() ||
      owner.length > 200 ||
      owner.includes(',')
    ) {
      throw new BadRequestException('Invalid snapshot owner.');
    }
    const { etag, snapshot } = await this.snapshots.read(
      id,
      owner,
      typeof ifNoneMatch === 'string' && ifNoneMatch.length <= 128
        ? ifNoneMatch
        : undefined,
    );
    if (etag) reply.header('etag', etag);
    if (!snapshot) {
      reply.status(304);
      return undefined;
    }
    return snapshot;
  }
}
