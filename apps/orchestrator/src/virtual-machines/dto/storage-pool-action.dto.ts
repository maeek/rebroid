import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  isStoragePoolTargetPath,
  STORAGE_POOL_NAME_PATTERN,
} from '../../libvirt/contracts/libvirt-storage-pool-lifecycle.port';
import { StoragePoolDto } from './host-inventory.dto';
import { HostReadStatusDto } from './host-read-status.dto';

@ValidatorConstraint({ name: 'storagePoolTargetPath' })
class StoragePoolTargetPathConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isStoragePoolTargetPath(value);
  }

  defaultMessage(): string {
    return 'path must be an absolute path without ".." segments or control characters';
  }
}

export class SetStoragePoolAutostartDto {
  @ApiProperty({
    description: 'Whether libvirt starts the pool when its host starts.',
  })
  @IsBoolean()
  enabled!: boolean;
}

export class CreateStoragePoolDto {
  @ApiProperty({
    description:
      'The pool name: a letter or digit first, then letters, digits, dots, underscores and hyphens, at most 64 characters.',
    example: 'images',
  })
  @IsString()
  @Matches(STORAGE_POOL_NAME_PATTERN)
  name!: string;

  @ApiProperty({ enum: ['dir'], description: 'Only directory pools.' })
  @IsIn(['dir'])
  type!: 'dir';

  @ApiProperty({
    description: 'The absolute target directory on the host.',
    example: '/var/lib/libvirt/images',
  })
  @IsString()
  @MaxLength(4096)
  @Validate(StoragePoolTargetPathConstraint)
  path!: string;

  @ApiProperty({
    description: 'Whether libvirt starts the pool with its host.',
  })
  @IsBoolean()
  autostart!: boolean;

  @ApiProperty({ description: 'Whether the pool is started once defined.' })
  @IsBoolean()
  start!: boolean;
}

export class StoragePoolActionResponseDto {
  @ApiProperty({ type: HostReadStatusDto }) host!: HostReadStatusDto;
  @ApiProperty({
    type: StoragePoolDto,
    description: 'The pool read again after the action.',
  })
  pool!: StoragePoolDto;
}
