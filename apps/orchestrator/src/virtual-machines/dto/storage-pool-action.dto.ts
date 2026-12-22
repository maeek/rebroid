import { ApiProperty } from '@nestjs/swagger';
import { StoragePoolDto } from './host-inventory.dto';
import { HostReadStatusDto } from './host-read-status.dto';

export class StoragePoolActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: StoragePoolDto,
    description: 'The pool read again after the action.',
  })
  pool!: StoragePoolDto;
}
