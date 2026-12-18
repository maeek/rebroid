import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { HostReadStatusDto } from './host-read-status.dto';
import { NetworkDto } from './host-inventory.dto';

export class SetNetworkAutostartDto {
  @ApiProperty({
    description: 'Whether libvirt starts the network when its host starts.',
  })
  @IsBoolean()
  enabled!: boolean;
}

export class NetworkActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: NetworkDto,
    description: 'The network read again after the action.',
  })
  network!: NetworkDto;
}

export class NetworkXmlResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({ description: 'The network’s XML as libvirt reports it.' })
  xml!: string;
}
