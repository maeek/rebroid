import { ApiProperty } from '@nestjs/swagger';
import { HostReadStatusDto } from './host-read-status.dto';
import { MachineSummaryDto } from './machine.dto';

export class MachineActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: MachineSummaryDto,
    description:
      'The machine read again after the action. After a shutdown request it usually still runs: the stop arrives through the inventory.',
  })
  machine!: MachineSummaryDto;
}
