import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  Min,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { AutomationProfileTargetDto } from './automation-request-target.dto';
import { IsWorkflowTarget, workflowTargetOpenApi } from './workflow-target';
import { AutomationLastStatus } from '../entities/automation.entity';
import {
  AutomationStartPolicy,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { AutomationTagDto } from './automation-definition.dto';
import {
  AutomationsGridFacetsDto,
  ListAutomationsGridQueryDto,
} from './automation.dto';

export class ListAutomationTriggersGridQueryDto extends ListAutomationsGridQueryDto {
  @ApiPropertyOptional({ example: 'daily smoke' })
  declare q?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  enabled?: 'true' | 'false';
}

class AutomationScheduleTriggerConfigDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  @IsOptional()
  @IsObject()
  inputs?: Record<string, string>;

  @ApiProperty({ example: '0 9 * * *' })
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  cronExpression!: string;

  @ApiPropertyOptional({
    enum: AutomationStartPolicy,
    default: AutomationStartPolicy.StartIfNeeded,
    description: 'For devices only.',
  })
  @IsOptional()
  @IsEnum(AutomationStartPolicy)
  startPolicy?: AutomationStartPolicy;
}

export class CreateAutomationTriggerDto extends AutomationProfileTargetDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', nullable: true },
    writeOnly: true,
  })
  @IsOptional()
  @IsObject()
  secretChanges?: Record<string, string | null>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  inputRevision?: number;

  @ApiProperty({ example: 'Daily setup' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  automationId!: string;

  @ApiPropertyOptional({ description: 'The device to run on.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetDeviceId?: string;

  @ApiPropertyOptional({
    ...workflowTargetOpenApi,
    description:
      'The machine to run on, instead of targetDeviceId. The profile fields and startPolicy are for devices only.',
  })
  @IsOptional()
  @IsWorkflowTarget()
  target?: WorkflowTargetRef;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ type: AutomationTagDto, isArray: true })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  tags?: AutomationTagDto[];

  @ApiProperty({ enum: AutomationTriggerType })
  @IsEnum(AutomationTriggerType)
  triggerType!: AutomationTriggerType;

  @ApiProperty({ type: AutomationScheduleTriggerConfigDto })
  @IsObject()
  triggerConfig!: Record<string, unknown>;
}

export class UpdateAutomationScheduleTriggerConfigDto extends PartialType(
  OmitType(AutomationScheduleTriggerConfigDto, ['startPolicy'] as const),
) {
  @ApiPropertyOptional({
    enum: AutomationStartPolicy,
    description: 'For devices only.',
  })
  @IsOptional()
  @IsEnum(AutomationStartPolicy)
  startPolicy?: AutomationStartPolicy;
}

export class UpdateAutomationTriggerDto extends PartialType(
  OmitType(CreateAutomationTriggerDto, ['triggerConfig'] as const),
) {
  @ApiPropertyOptional({
    type: UpdateAutomationScheduleTriggerConfigDto,
    description: 'Omitted schedule settings retain their current values.',
  })
  @IsOptional()
  @IsObject()
  triggerConfig?: Record<string, unknown>;
}

export class AutomationTriggerDto {
  @ApiPropertyOptional({ type: String, isArray: true })
  configuredSecrets?: string[];

  @ApiPropertyOptional()
  inputRevision?: number;

  @ApiProperty()
  id!: string;

  @ApiProperty()
  ownerUserId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty()
  automationId!: string;

  @ApiProperty({
    description:
      'The id of a device, the UUID of a virtual machine, or the name of a container.',
  })
  targetDeviceId!: string;

  @ApiProperty(workflowTargetOpenApi)
  target!: WorkflowTargetRef;

  @ApiProperty({ type: String, nullable: true })
  profileMode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  profileName!: string | null;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: AutomationTagDto, isArray: true })
  tags!: AutomationTagDto[];

  @ApiProperty({ enum: AutomationTriggerType })
  triggerType!: AutomationTriggerType;

  @ApiProperty({ type: Object })
  triggerConfig!: Record<string, unknown>;

  @ApiProperty({ type: String, nullable: true })
  lastRunAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastRunId!: string | null;

  @ApiPropertyOptional({
    description:
      'When the last tick started no run. Only there while no run is newer.',
  })
  lastSkippedAt?: string;

  @ApiProperty({ type: String, nullable: true })
  nextRunAt!: string | null;

  @ApiProperty({ enum: AutomationLastStatus })
  lastStatus!: AutomationLastStatus;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

class AutomationTriggersGridFacetsDto extends AutomationsGridFacetsDto {}

export class AutomationTriggersGridPageDto {
  @ApiProperty({ type: AutomationTriggerDto, isArray: true })
  items!: AutomationTriggerDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty({ type: AutomationTriggersGridFacetsDto })
  facets!: AutomationTriggersGridFacetsDto;
}
