import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ScheduledTaskKind,
  ScheduledTaskLastStatus,
} from '../entities/scheduled-task.entity';

class ScheduledTaskPayloadDto {
  @ApiPropertyOptional({
    description: 'Only for prune_images. Defaults to true.',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  danglingOnly?: boolean;

  @ApiPropertyOptional({
    description:
      'Retention period in days for runtime logs and build or workflow history.',
    example: 30,
    minimum: 1,
    maximum: 3650,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  retentionDays?: number;

  @ApiPropertyOptional({
    description:
      'Only for the virtual machine power actions: the id of the machine host.',
    example: 'local',
  })
  @IsOptional()
  @IsString()
  hostId?: string;

  @ApiPropertyOptional({
    description:
      'Only for the virtual machine power actions: the libvirt UUID of the machine.',
    example: 'a0000000-0000-4000-8000-000000000001',
  })
  @IsOptional()
  @IsString()
  uuid?: string;
}

export class CreateScheduledTaskDto {
  @ApiProperty({ example: 'Weekly Docker cleanup' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiProperty({ example: '0 3 * * 0' })
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  cronExpression!: string;

  @ApiProperty({ example: 'prune_images' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  actionType!: string;

  @ApiPropertyOptional({ type: ScheduledTaskPayloadDto, nullable: true })
  @IsOptional()
  @IsObject()
  payload?: ScheduledTaskPayloadDto | null;
}

export class UpdateScheduledTaskDto extends PartialType(
  CreateScheduledTaskDto,
) {}

export class ScheduledTaskDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ enum: ScheduledTaskKind })
  kind!: ScheduledTaskKind;

  @ApiProperty({ type: String, nullable: true })
  predefinedKey!: string | null;

  @ApiProperty()
  cronExpression!: string;

  @ApiProperty({ example: 'prune_images' })
  actionType!: string;

  @ApiProperty({ type: ScheduledTaskPayloadDto, nullable: true })
  payload!: ScheduledTaskPayloadDto | null;

  @ApiProperty({ type: String, nullable: true })
  lastRunAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  nextRunAt!: string | null;

  @ApiProperty({ enum: ScheduledTaskLastStatus })
  lastStatus!: ScheduledTaskLastStatus;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class SchedulePreviewQueryDto {
  @ApiProperty({ example: '0 3 * * *', minLength: 5, maxLength: 120 })
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  cronExpression!: string;
}

export class SchedulePreviewDto {
  @ApiProperty({ example: 'Europe/Warsaw' })
  timeZone!: string;

  @ApiProperty({ format: 'date-time' })
  nextRunAt!: string;
}

export class ScheduledTaskActionDto {
  @ApiProperty({ example: 'prune_images' })
  type!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty()
  description!: string;
}
