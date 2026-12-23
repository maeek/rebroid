import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AutomationRunDto,
  ListActiveAutomationRunsQueryDto,
} from './automation-run.dto';

export class ApplicationWorkflowScopeDto extends ListActiveAutomationRunsQueryDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  targetDeviceId!: string;

  @ApiPropertyOptional({
    maxLength: 64,
    description:
      'The libvirt host of a virtual machine, whose UUID is in targetDeviceId. Left out for a device.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  targetHostId?: string;
}

export class ListApplicationWorkflowRunsDto extends ApplicationWorkflowScopeDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({
    maxLength: 120,
    description: 'Only runs of this workflow.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  automationId?: string;
}

class ApplicationWorkflowRunRowDto extends PickType(AutomationRunDto, [
  'id',
  'automationId',
  'status',
  'trigger',
  'draft',
  'createdAt',
  'startedAt',
  'completedAt',
] as const) {
  @ApiProperty({ type: String, nullable: true })
  automationName!: string | null;
}

export class ApplicationWorkflowRunPageDto {
  @ApiProperty({ type: ApplicationWorkflowRunRowDto, isArray: true })
  items!: ApplicationWorkflowRunRowDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  pageSize!: number;
}

export class ApplicationWorkflowRunDto extends AutomationRunDto {
  @ApiProperty({ type: String, nullable: true })
  automationName!: string | null;
}
