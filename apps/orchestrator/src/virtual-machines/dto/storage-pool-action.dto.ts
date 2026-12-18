import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { StoragePoolDto } from './host-inventory.dto';
import { HostReadStatusDto } from './host-read-status.dto';

export class SetStoragePoolAutostartDto {
  @ApiProperty({
    description: 'Whether libvirt starts the pool when its host starts.',
  })
  @IsBoolean()
  enabled!: boolean;
}

export class StoragePoolActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: StoragePoolDto,
    description: 'The pool read again after the action.',
  })
  pool!: StoragePoolDto;
}
