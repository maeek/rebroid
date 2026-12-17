import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { HostReadStatusDto } from './host-read-status.dto';
import { MachineSummaryDto } from './machine.dto';

export class SetMachineAutostartDto {
  @ApiProperty({
    description: 'Whether libvirt starts the machine when its host starts.',
  })
  @IsBoolean()
  enabled!: boolean;
}

export class MachineActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: MachineSummaryDto,
    description:
      'The machine read again after the action. After a shutdown request it usually still runs: the stop arrives through the inventory.',
  })
  machine!: MachineSummaryDto;
}
