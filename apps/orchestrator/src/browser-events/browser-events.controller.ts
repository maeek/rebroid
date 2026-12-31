import {
  createLiveEventsTokenSchema,
  revokeLiveEventsSchema,
  type CreateLiveEventsToken,
  type LiveEventsToken,
  type RevokeLiveEvents,
} from '@rebroid/core/contracts/live-events';
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { BrowserEventStreamService } from './browser-event-stream.service';

/**
 * For the web service only. No feature gates it: the stream serves every page,
 * and a revocation must work whatever is turned off. The WebSocket itself is a
 * raw route.
 */
@Controller('events')
export class BrowserEventsController {
  constructor(private readonly stream: BrowserEventStreamService) {}

  /**
   * A single-use token that opens or renews the live stream of one browser tab
   * for 60 seconds.
   */
  @Post('token')
  @HttpCode(201)
  createToken(
    @Body({ schema: createLiveEventsTokenSchema })
    dto: CreateLiveEventsToken,
  ): LiveEventsToken {
    return this.stream.createToken(dto);
  }

  @Post('revoke')
  @HttpCode(204)
  revoke(
    @Body({ schema: revokeLiveEventsSchema }) dto: RevokeLiveEvents,
  ): void {
    this.stream.revoke(dto.ownerUserIds);
  }
}
