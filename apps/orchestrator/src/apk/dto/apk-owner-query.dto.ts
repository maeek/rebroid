import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';

export class ApkOwnerQueryDto {
  @ApiPropertyOptional({ example: 'admin' })
  @IsOptional()
  @IsString()
  ownerUserId?: string;
}

export class RequiredApkOwnerQueryDto {
  @ApiProperty({ example: 'admin' })
  @IsString()
  @Matches(/\S/)
  ownerUserId!: string;
}
