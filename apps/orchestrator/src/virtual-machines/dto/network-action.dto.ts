import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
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

class NetworkDhcpRangeDto {
  @ApiProperty({ example: '192.168.50.100' })
  @IsString()
  @MaxLength(15)
  start!: string;

  @ApiProperty({ example: '192.168.50.200' })
  @IsString()
  @MaxLength(15)
  end!: string;
}

class NetworkIpv4Dto {
  @ApiProperty({
    example: '192.168.50.1',
    description: 'The network’s own address on the host.',
  })
  @IsString()
  @MaxLength(15)
  address!: string;

  @ApiProperty({ minimum: 8, maximum: 30 })
  @IsInt()
  @Min(8)
  @Max(30)
  prefix!: number;

  @ApiPropertyOptional({
    type: NetworkDhcpRangeDto,
    nullable: true,
    description: 'The DHCP range; absent or null runs no DHCP.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkDhcpRangeDto)
  dhcp?: NetworkDhcpRangeDto | null;
}

export class CreateNetworkDto {
  @ApiProperty({ example: 'lab', maxLength: 63 })
  @IsString()
  @MaxLength(63)
  name!: string;

  @ApiProperty({ enum: ['nat', 'isolated'] })
  @IsIn(['nat', 'isolated'])
  forward!: 'nat' | 'isolated';

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 15,
    description: 'The host bridge’s name; absent lets libvirt pick one.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(15)
  bridge?: string | null;

  @ApiProperty({ type: NetworkIpv4Dto })
  @ValidateNested()
  @Type(() => NetworkIpv4Dto)
  ipv4!: NetworkIpv4Dto;

  @ApiProperty({
    description: 'Whether libvirt starts the network with its host.',
  })
  @IsBoolean()
  autostart!: boolean;

  @ApiProperty({
    description: 'Whether to start the network after defining it.',
  })
  @IsBoolean()
  start!: boolean;
}

export class CreateNetworkResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: NetworkDto,
    description: 'The network read again after it was created.',
  })
  network!: NetworkDto;
  @ApiProperty({
    enum: ['start', 'autostart'],
    isArray: true,
    description:
      'The steps after defining that failed. The network exists either way.',
  })
  incomplete!: ('start' | 'autostart')[];
}
