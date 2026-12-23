import {
  availableMachineTypes,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { AUTOMATION_DRAFT_PROMPT_MAX_LENGTH } from '@rebroid/core/automation/yaml-draft';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsEnum,
  IsIn,
  IsInt,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AutomationLastStatus } from '../entities/automation.entity';
import {
  AutomationDefinitionDto,
  AutomationTagDto,
  WorkflowMachineRequestDto,
  WorkflowValueInputDto,
} from './automation-definition.dto';

import { AutomationOwnerDto } from './automation-request-target.dto';
import { AutomationAiModelSelectionDto } from './automation-ai-model-selection.dto';

export class CreateAutomationDto extends AutomationOwnerDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', nullable: true },
    writeOnly: true,
    description:
      'Set a secret default, or send null to remove it. Omitted keys are preserved.',
  })
  @IsOptional()
  @IsObject()
  secretChanges?: Record<string, string | null>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  inputRevision?: number;

  @ApiPropertyOptional({
    description:
      'YAML automation definition. Required unless definition is supplied.',
  })
  @IsOptional()
  @IsString()
  yaml?: string;

  @ApiPropertyOptional({ type: AutomationDefinitionDto })
  @IsOptional()
  @IsObject()
  definition?: AutomationDefinitionDto;
}

export class UpdateAutomationDto extends PartialType(CreateAutomationDto) {}

export class ValidateAutomationYamlDto {
  @ApiProperty({ example: 'apiVersion: rebroid.io/automation/v3\n...' })
  @IsString()
  yaml!: string;
}

class DraftAutomationYamlClarificationDto {
  @ApiProperty({ example: 'Which app package should this workflow launch?' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  question!: string;

  @ApiProperty({ example: 'Use the uploaded app package.' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  answer!: string;
}

export class DraftAutomationYamlDto extends AutomationAiModelSelectionDto {
  @ApiProperty({
    example: 'Log in to the app and verify the home screen opens.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(AUTOMATION_DRAFT_PROMPT_MAX_LENGTH)
  prompt!: string;

  @ApiPropertyOptional({
    enum: availableMachineTypes,
    description: 'What the drafted workflow runs on. Defaults to android.',
  })
  @IsOptional()
  @IsIn(availableMachineTypes)
  machineType?: WorkflowMachineType;

  @ApiPropertyOptional({
    type: String,
    isArray: true,
    example: ['screen.tap', 'android.waitForText'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  allowedTools?: string[];

  @ApiPropertyOptional({
    type: DraftAutomationYamlClarificationDto,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => DraftAutomationYamlClarificationDto)
  clarifications?: DraftAutomationYamlClarificationDto[];
}

export class ListAutomationsGridQueryDto extends AutomationOwnerDto {
  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ example: 'login smoke' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ example: 'smoke' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  tag?: string;

  @ApiPropertyOptional({ example: 'app-123' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  targetDeviceId?: string;

  @ApiPropertyOptional({
    description:
      'The libvirt host of the virtual machine whose UUID is in targetDeviceId, or container-engine for the container it names.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetHostId?: string;

  @ApiPropertyOptional({ enum: AutomationLastStatus })
  @IsOptional()
  @IsEnum(AutomationLastStatus)
  status?: AutomationLastStatus;

  @ApiPropertyOptional({ enum: ['all', 'never', '7d', '30d', '90d'] })
  @IsOptional()
  @IsIn(['all', 'never', '7d', '30d', '90d'])
  lastRun?: 'all' | 'never' | '7d' | '30d' | '90d';

  @ApiPropertyOptional({ example: 'updatedAt:desc,name:asc' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  sort?: string;
}

export class AutomationSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  ownerUserId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: WorkflowMachineRequestDto, isArray: true })
  machineInputs!: WorkflowMachineRequestDto[];

  @ApiProperty({ type: AutomationTagDto, isArray: true })
  tags!: AutomationTagDto[];

  @ApiProperty({ type: String, nullable: true })
  lastRunAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastRunId!: string | null;

  @ApiProperty({ enum: AutomationLastStatus })
  lastStatus!: AutomationLastStatus;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class AutomationDto extends AutomationSummaryDto {
  @ApiPropertyOptional({ type: String, isArray: true })
  configuredSecrets?: string[];

  @ApiPropertyOptional()
  inputRevision?: number;

  @ApiProperty({ type: AutomationDefinitionDto })
  definition!: AutomationDefinitionDto;

  @ApiProperty()
  yaml!: string;
}

/** A virtual machine that a schedule runs on. */
class ScheduledVirtualMachineDto {
  @ApiProperty()
  hostId!: string;

  @ApiProperty()
  uuid!: string;
}

/** A container that a schedule runs on. */
class ScheduledContainerDto {
  @ApiProperty()
  name!: string;
}

class AutomationGridRowDto extends AutomationSummaryDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  stepCount!: number;

  @ApiProperty({ type: String, isArray: true })
  targetDeviceIds!: string[];

  @ApiProperty({ type: ScheduledVirtualMachineDto, isArray: true })
  targetVirtualMachines!: ScheduledVirtualMachineDto[];

  @ApiProperty({ type: ScheduledContainerDto, isArray: true })
  targetContainers!: ScheduledContainerDto[];
}

export class RunnableAutomationOptionDto {
  @ApiProperty({ type: WorkflowMachineRequestDto, isArray: true })
  machineInputs!: WorkflowMachineRequestDto[];

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  inputRevision?: number;

  @ApiPropertyOptional({ type: WorkflowValueInputDto, isArray: true })
  inputs?: WorkflowValueInputDto[];

  @ApiPropertyOptional({ type: String, isArray: true })
  configuredSecrets?: string[];

  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;
}

export class AutomationOptionDto extends RunnableAutomationOptionDto {
  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: AutomationTagDto, isArray: true })
  tags!: AutomationTagDto[];

  @ApiProperty({ type: 'integer', minimum: 0 })
  topLevelStepCount!: number;
}

export class AutomationsGridFacetsDto {
  @ApiProperty({ type: String, isArray: true })
  tags!: string[];

  @ApiProperty({ type: String, isArray: true })
  targetDeviceIds!: string[];
}

export class AutomationsGridPageDto {
  @ApiProperty({ type: AutomationGridRowDto, isArray: true })
  items!: AutomationGridRowDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty({ type: AutomationsGridFacetsDto })
  facets!: AutomationsGridFacetsDto;
}

export class AutomationValidationDto {
  @ApiProperty()
  valid!: boolean;

  @ApiProperty({ type: AutomationDefinitionDto, nullable: true })
  definition!: AutomationDefinitionDto | null;

  @ApiProperty({ type: String, example: '', nullable: true })
  yaml!: string | null;

  @ApiProperty({ type: String, isArray: true })
  errors!: string[];
}
