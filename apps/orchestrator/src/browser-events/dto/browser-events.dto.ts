import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  Length,
} from 'class-validator';
import {
  featureFlagKeys,
  type FeatureFlagKey,
} from '../../feature-flags/feature-flag.registry';
import type { ChangeTopic } from '../contracts/change-bus.port';

const maxUserIdLength = 200;
const grantScopes = ['all', 'owner'] as const;

export class CreateBrowserEventsTokenDto {
  @ApiProperty({ minLength: 1, maxLength: maxUserIdLength })
  @IsString()
  @Length(1, maxUserIdLength)
  userId!: string;

  @ApiProperty({
    enum: grantScopes,
    description:
      '`all` for administrators; `owner` limits the stream to what the account owns.',
  })
  @IsIn(grantScopes)
  scope!: (typeof grantScopes)[number];

  @ApiProperty({
    enum: featureFlagKeys,
    isArray: true,
    description:
      'The features whose feeds the account may receive, whether or not they are on.',
  })
  @IsArray()
  @ArrayUnique()
  @IsIn(featureFlagKeys, { each: true })
  feeds!: FeatureFlagKey[];
}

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

export class RevokeBrowserEventsDto {
  @ApiProperty({
    type: 'array',
    minItems: 1,
    maxItems: 256,
    items: { type: 'string', minLength: 1, maxLength: maxUserIdLength },
    description: 'Accounts whose streams close and whose unused tokens stop.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(256)
  @IsString({ each: true })
  @Length(1, maxUserIdLength, { each: true })
  ownerUserIds!: string[];
}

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
