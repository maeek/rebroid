import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits';

const { maxUserIdLength } = machineMetadataLimits;

export class RevokeConsoleSessionsDto {
  @ApiProperty({
    type: 'array',
    minItems: 1,
    maxItems: 256,
    items: { type: 'string', minLength: 1, maxLength: maxUserIdLength },
    description:
      'Accounts whose open consoles close and whose unopened sessions and mints in flight are refused.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(256)
  @IsString({ each: true })
  @Length(1, maxUserIdLength, { each: true })
  @Matches(/^\S(?:.*\S)?$/, { each: true })
  ownerUserIds!: string[];
}

export class RevokedConsoleSessionsDto {
  @ApiProperty({
    minimum: 0,
    description: 'Consoles closed and unopened sessions forgotten.',
  })
  revoked!: number;
}
