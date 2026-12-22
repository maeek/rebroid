import { ApiProperty } from '@nestjs/swagger';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
} from '../console/sessions/console-session-policy';
import type { MintedConsole } from '../console/sessions/console-session.service';
import { consoleSessionsPath } from '../console/sessions/console-session.store';

export class ConsoleCapabilitiesDto {
  @ApiProperty({ description: 'Send keyboard and pointer input.' })
  control!: boolean;

  @ApiProperty({ description: 'Share the clipboard with the machine.' })
  clipboard!: boolean;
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
