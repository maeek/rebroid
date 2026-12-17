import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, ValidateNested } from 'class-validator';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
} from '../console/sessions/console-session-policy';
import type { MintedConsole } from '../console/sessions/console-session.service';
import { consoleSessionsPath } from '../console/sessions/console-session.store';

export class ConsoleCapabilitiesDto {
  @ApiProperty({ description: 'Send keyboard and pointer input.' })
  @IsBoolean()
  control!: boolean;

  @ApiProperty({ description: 'Share the clipboard with the machine.' })
  @IsBoolean()
  clipboard!: boolean;
}

export class CreateConsoleSessionDto {
  @ApiProperty({
    type: ConsoleCapabilitiesDto,
    description:
      'What web grants the user from their permissions; viewing is always implied. The session never allows more than the account still holds.',
  })
  @IsDefined()
  @ValidateNested()
  @Type(() => ConsoleCapabilitiesDto)
  capabilities!: ConsoleCapabilitiesDto;
}

export class ConsoleSessionDto {
  @ApiProperty({ format: 'uuid' }) sessionId!: string;

  @ApiProperty({
    description:
      'The path of the browser WebSocket on the public host, `/console/vm/sessions/<sessionId>`.',
  })
  path!: string;

  @ApiProperty({
    format: 'date-time',
    description: 'The session can be opened once, until this time.',
  })
  expiresAt!: string;

  @ApiProperty({
    type: ConsoleCapabilitiesDto,
    description:
      'What the console allows the viewer to do, which can be less than was asked for.',
  })
  capabilities!: ConsoleCapabilitiesDto;

  @ApiProperty({
    enum: ['agent-connected', 'agent-disconnected', 'unavailable'],
    description:
      'The clipboard channel. `agent-disconnected` still counts as available: the guest agent may connect later.',
  })
  clipboard!: 'agent-connected' | 'agent-disconnected' | 'unavailable';

  @ApiProperty({
    enum: ['tablet', 'relative-only'],
    description: 'Whether the machine has an absolute pointer.',
  })
  pointer!: 'tablet' | 'relative-only';

  @ApiProperty({
    enum: ['unknown'],
    description: 'Whether the guest follows a resize; not known yet.',
  })
  resizable!: 'unknown';
}

/** The response of a mint. `socket` and every other host detail of the console info stay out. */
export const consoleSessionDto = ({
  session,
  info,
}: MintedConsole): ConsoleSessionDto => ({
  sessionId: session.id,
  path: `${consoleSessionsPath}/${session.id}`,
  expiresAt: new Date(session.admitBy).toISOString(),
  capabilities: capabilitiesOfPolicy(consolePolicyOf(session.capabilities)),
  clipboard: info.clipboard.state,
  pointer: info.pointer,
  resizable: 'unknown',
});
