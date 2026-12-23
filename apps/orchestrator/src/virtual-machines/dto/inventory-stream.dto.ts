import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ConsoleAutomation } from '@rebroid/core/virtual-machines/console';
import type { MachineSummary } from '@rebroid/core/virtual-machines/machines';
import { HostReadStatusDto } from './host-read-status.dto';

const consoleAutomation = {
  $ref: '#/components/schemas/ConsoleAutomationDto',
};
const machineSummary = { $ref: '#/components/schemas/MachineSummaryDto' };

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
  @ApiProperty({ allOf: [consoleAutomation] }) console!: ConsoleAutomation;
}

/**
 * One change of the caller's inventory, the `event` of the live stream's frames
 * (`browser-events`). Only the fields of its `kind` are set:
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

  @ApiPropertyOptional({ type: 'array', items: machineSummary })
  machines?: MachineSummary[];

  @ApiPropertyOptional({ allOf: [machineSummary] })
  machine?: MachineSummary;

  @ApiPropertyOptional({
    type: VirtualMachineConsoleStateDto,
    isArray: true,
    description:
      'In a snapshot: the machines whose console an automation holds. Absent when none does.',
  })
  consoles?: VirtualMachineConsoleStateDto[];

  @ApiPropertyOptional({ allOf: [consoleAutomation] })
  console?: ConsoleAutomation;

  @ApiPropertyOptional() hostId?: string;
  @ApiPropertyOptional() uuid?: string;
}
