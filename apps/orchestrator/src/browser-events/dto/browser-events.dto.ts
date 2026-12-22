import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ownerUserIdSchema,
  ownerUserIdsSchema,
} from '@rebroid/core/virtual-machines/metadata';
import { request } from '@rebroid/core/virtual-machines/schema';
import { z } from 'zod';
import { featureFlagKeys } from '../../feature-flags/feature-flag.registry';
import type { ChangeTopic } from '../contracts/change-bus.port';

export const createBrowserEventsTokenSchema = request(
  'CreateBrowserEventsTokenDto',
  {
    userId: ownerUserIdSchema,
    scope: z.enum(['all', 'owner']).meta({
      description:
        '`all` for administrators; `owner` limits the stream to what the account owns.',
    }),
    feeds: z
      .array(z.enum(featureFlagKeys))
      .refine((feeds) => new Set(feeds).size === feeds.length)
      .meta({
        description:
          'The features whose feeds the account may receive, whether or not they are on.',
      }),
  },
);
export type CreateBrowserEventsToken = z.output<
  typeof createBrowserEventsTokenSchema
>;

export class BrowserEventsTokenDto {
  @ApiProperty({
    description:
      'Single-use token: it opens the WebSocket at /api/v1/events/ws?token=..., or renews an open one that is sent `{"type":"renew","token":"..."}`.',
  })
  token!: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'When the token stops working. The stream it opened or renewed ends then too, unless it was renewed again.',
  })
  expiresAt!: string;
}

export const revokeBrowserEventsSchema = request('RevokeBrowserEventsDto', {
  ownerUserIds: ownerUserIdsSchema.meta({
    description: 'Accounts whose streams close and whose unused tokens stop.',
  }),
});
export type RevokeBrowserEvents = z.output<typeof revokeBrowserEventsSchema>;

export const browserEventFrameTypes = [
  'ready',
  'changed',
  'event',
  'heartbeat',
] as const;

/**
 * What the WebSocket sends: `ready` once it is open and hears every change
 * from then on, so what was read before may be out of date, `changed` (topic:
 * what to read again), `event` (event: one change of a domain's feed, whose
 * snapshot comes first) and `heartbeat` (at) every 15 seconds.
 */
export class BrowserEventFrameDto {
  @ApiProperty({ enum: browserEventFrameTypes })
  type!: (typeof browserEventFrameTypes)[number];

  @ApiPropertyOptional({
    type: String,
    description: '`devices`, `features`, `restore`, `runs` or `run:<run id>`.',
  })
  topic?: ChangeTopic;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  event?: object;

  @ApiPropertyOptional({ format: 'date-time' }) at?: string;
}
