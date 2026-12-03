import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { RunAutomationDto } from './automation-run.dto';

export class ApiRunRequestDto extends RunAutomationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  apiTokenId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/)
  deliveryKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/)
  requestDigest?: string;
}

export class ApiRunReceiptDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
}
