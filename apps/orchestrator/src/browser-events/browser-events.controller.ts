import {
  createLiveEventsTokenSchema,
  liveEventFrameSchema,
  liveEventsTokenSchema,
  revokeLiveEventsSchema,
  type CreateLiveEventsToken,
  type LiveEventsToken,
  type RevokeLiveEvents,
} from '@rebroid/core/contracts/live-events';
import { extraModelsOf } from '../common/zod-to-openapi';
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BrowserEventStreamService } from './browser-event-stream.service';

/**
 * For the web service only. No feature gates it: the stream serves every page,
 * and a revocation must work whatever is turned off. The WebSocket itself is a
 * raw route, so its frames are documented here.
 */
@ApiTags('events')
@ApiExtraModels(...extraModelsOf(liveEventFrameSchema))
@Controller('events')
export class BrowserEventsController {
  constructor(private readonly stream: BrowserEventStreamService) {}

  @Post('token')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'A single-use token that opens or renews the live stream of one browser tab for 60 seconds.',
  })
  @ApiCreatedResponse({ standardSchema: liveEventsTokenSchema })
  createToken(
    @Body({ schema: createLiveEventsTokenSchema })
    dto: CreateLiveEventsToken,
  ): LiveEventsToken {
    return this.stream.createToken(dto);
  }

  @Post('revoke')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Close the live streams of the supplied accounts and drop their unused tokens.',
  })
  @ApiNoContentResponse()
  revoke(
    @Body({ schema: revokeLiveEventsSchema }) dto: RevokeLiveEvents,
  ): void {
    this.stream.revoke(dto.ownerUserIds);
  }
}
