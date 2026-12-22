import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConsoleAutomationDto } from './vm-console.dto';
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
      'When the token stops working. A stream it opened or renewed ends then too, unless it was sent `{"type":"renew","token":"..."}` with a new token before.',
  })
  expiresAt!: string;
}

export const streamEventKinds = [
  'snapshot',
  'host',
  'host-machines',
  'machine',
  'machine-removed',
  'console',
] as const;

/** A machine whose console an automation holds, in a snapshot. */
export class VirtualMachineConsoleStateDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() uuid!: string;
  @ApiProperty({ type: ConsoleAutomationDto }) console!: ConsoleAutomationDto;
}

/**
 * One change of the caller's inventory. Only the fields of its `kind` are set:
 * `snapshot` (hosts, machines: everything the caller sees, sent first),
 * `host` (host: its state or freshness changed), `host-machines` (host,
 * machines: the host was read again, replace its machines), `machine`
 * (machine: added or changed), `machine-removed` (hostId, uuid), `console`
 * (hostId, uuid, console: an automation took or left the machine's console, or
 * changed whether viewers' input is blocked; a machine without one is idle).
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

  @ApiPropertyOptional({
    type: VirtualMachineConsoleStateDto,
    isArray: true,
    description:
      'In a snapshot: the machines whose console an automation holds. Absent when none does.',
  })
  consoles?: VirtualMachineConsoleStateDto[];

  @ApiPropertyOptional({ type: ConsoleAutomationDto })
  console?: ConsoleAutomationDto;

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
