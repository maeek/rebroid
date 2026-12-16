import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HostReadStatusDto } from './host-read-status.dto';
import { MachineSummaryDto } from './machine.dto';

export class VirtualMachineStreamTokenDto {
  @ApiProperty({
    description:
      'Single-use token for the WebSocket at /api/v1/virtual-machines/events/ws?token=...',
  })
  token!: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'When the token stops working. A stream that is open then ends too: ask for a new token and reconnect.',
  })
  expiresAt!: string;
}

export const streamEventKinds = [
  'snapshot',
  'host',
  'host-machines',
  'machine',
  'machine-removed',
] as const;

/**
 * One change of the caller's inventory. Only the fields of its `kind` are set:
 * `snapshot` (hosts, machines: everything the caller sees, sent first),
 * `host` (host: its state or freshness changed), `host-machines` (host,
 * machines: the host was read again, replace its machines), `machine`
 * (machine: added or changed), `machine-removed` (hostId, uuid).
 */
export class VirtualMachineStreamEventDto {
  @ApiProperty({ enum: streamEventKinds })
  kind!: (typeof streamEventKinds)[number];

  @ApiPropertyOptional({ type: HostReadStatusDto, isArray: true })
  hosts?: HostReadStatusDto[];

  @ApiPropertyOptional({ type: HostReadStatusDto })
  host?: HostReadStatusDto;

  @ApiPropertyOptional({ type: MachineSummaryDto, isArray: true })
  machines?: MachineSummaryDto[];

  @ApiPropertyOptional({ type: MachineSummaryDto })
  machine?: MachineSummaryDto;

  @ApiPropertyOptional() hostId?: string;
  @ApiPropertyOptional() uuid?: string;
}

/** What the WebSocket sends: events, and a heartbeat every 15 seconds. */
export class VirtualMachineStreamMessageDto {
  @ApiProperty({ enum: ['event', 'heartbeat'] })
  type!: 'event' | 'heartbeat';

  @ApiPropertyOptional({ type: VirtualMachineStreamEventDto })
  event?: VirtualMachineStreamEventDto;

  @ApiPropertyOptional({ format: 'date-time' }) at?: string;
}
