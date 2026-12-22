import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBooleanString,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class ApplicationRuntimeFilesQueryDto {
  @ApiPropertyOptional({
    example: '/data',
    description: 'Absolute path inside the active runtime data volume.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  path?: string;
}

export class ApplicationRuntimeDataFileUploadQueryDto extends ApplicationRuntimeFilesQueryDto {
  @ApiPropertyOptional({
    example: 'false',
    description:
      'Replace an existing file with the same name. Omitted uploads fail on conflicts.',
  })
  @IsOptional()
  @IsBooleanString()
  overwrite?: string;
}
