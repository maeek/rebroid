import { AutomationRunEventDto } from './automation-run-event.dto';
import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ListAutomationsGridQueryDto } from './automation.dto';
import { ShortcutInvocationDto } from './shortcut-invocation.dto';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
  type AutomationRunTargetKind,
} from '../entities/automation-run.entity';
import { IsWorkflowTarget, workflowTargetOpenApi } from './workflow-target';
import {
  AutomationOwnerDto,
  AutomationRunTargetDto,
} from './automation-request-target.dto';

const targetKindProperty = {
  enum: ['managed', 'external', 'virtual-machine', 'container'],
};
const targetHostIdProperty = {
  type: String,
  description:
    'The libvirt host of a virtual machine, whose UUID is in targetDeviceId.',
};
const targetContainerIdProperty = {
  type: String,
  description:
    'The id of the container the run is bound to, whose name is in targetDeviceId.',
};

export class RunAutomationDto extends AutomationRunTargetDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  inputRevision?: number;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    writeOnly: true,
  })
  @IsOptional()
  @IsObject()
  inputs?: Record<string, string>;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Preserve the current managed profile when starting or attaching.',
  })
  @IsOptional()
  @IsBoolean()
  useCurrentProfile?: boolean;

  @ApiPropertyOptional({ type: ShortcutInvocationDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ShortcutInvocationDto)
  shortcutInvocation?: ShortcutInvocationDto;

  @ApiPropertyOptional({
    type: String,
    example: '98a530d6-a45d-466a-9cb4-c023067c4971',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetDeviceId?: string | null;

  @ApiPropertyOptional({
    ...workflowTargetOpenApi,
    description:
      'The machine to run on, instead of targetDeviceId. The attachment, profile and startup fields are for devices only.',
  })
  @IsOptional()
  @IsWorkflowTarget()
  target?: WorkflowTargetRef;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsString()
  @MaxLength(36)
  attachmentId?: string;

  @ApiPropertyOptional({
    description:
      'Runs this unsaved YAML definition once in place of the stored one. The stored workflow does not change.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1_000_000)
  draftYaml?: string;
}

export class ListAutomationRunsQueryDto extends AutomationOwnerDto {
  @ApiPropertyOptional({ example: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListActiveAutomationRunsQueryDto extends AutomationOwnerDto {}

export class ActiveAutomationRunDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  automationId!: string;

  @ApiProperty()
  targetDeviceId!: string;

  @ApiProperty(targetKindProperty)
  targetKind!: AutomationRunTargetKind;

  @ApiPropertyOptional(targetHostIdProperty)
  targetHostId?: string;

  @ApiPropertyOptional(targetContainerIdProperty)
  targetContainerId?: string;

  @ApiProperty({
    enum: [AutomationRunStatus.Queued, AutomationRunStatus.Running],
  })
  status!: AutomationRunStatus.Queued | AutomationRunStatus.Running;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ type: String, nullable: true })
  workflowName!: string | null;
}

class AutomationStepResultDto {
  @ApiProperty({ example: 'wake-device' })
  stepId!: string;

  @ApiProperty({ example: 'android.viewerCommand' })
  uses!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  parentStepId?: string | null;

  @ApiPropertyOptional({ example: 'steps[0].then[0]' })
  path?: string;

  @ApiProperty({ enum: ['success', 'failed', 'skipped'] })
  status!: 'success' | 'failed' | 'skipped';

  @ApiProperty()
  startedAt!: string;

  @ApiProperty()
  completedAt!: string;

  @ApiPropertyOptional({ type: Object, nullable: true })
  output!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  error!: string | null;
}

export class AutomationRunDto {
  @ApiPropertyOptional()
  webhookEndpointId?: string;

  @ApiProperty()
  id!: string;

  @ApiProperty()
  automationId!: string;

  @ApiProperty({ type: String, nullable: true })
  automationTriggerId!: string | null;

  @ApiProperty()
  ownerUserId!: string;

  @ApiProperty()
  targetDeviceId!: string;

  @ApiProperty(targetKindProperty)
  targetKind!: AutomationRunTargetKind;

  @ApiPropertyOptional(targetHostIdProperty)
  targetHostId?: string;

  @ApiPropertyOptional(targetContainerIdProperty)
  targetContainerId?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  targetAttachmentId?: string | null;

  @ApiProperty({ type: String, nullable: true })
  targetProfileMode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  targetProfileName!: string | null;

  @ApiProperty({ enum: AutomationRunTrigger })
  trigger!: AutomationRunTrigger;

  @ApiPropertyOptional({
    description:
      'True when the run tested unsaved editor changes instead of the saved workflow.',
  })
  draft?: boolean;

  @ApiProperty({ enum: AutomationRunStatus })
  status!: AutomationRunStatus;

  @ApiProperty({ type: String, nullable: true })
  startedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  completedAt!: string | null;

  @ApiProperty({ type: AutomationStepResultDto, isArray: true })
  stepResults!: AutomationStepResultDto[];

  @ApiProperty({ type: String, nullable: true })
  error!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiPropertyOptional({
    description: 'Request ID recorded for a failed service request.',
  })
  failureRequestId?: string;

  @ApiPropertyOptional({ description: 'Code recorded for a failed run.' })
  failureCode?: string;

  @ApiProperty()
  updatedAt!: string;
}

export class AutomationRunHistoryRowDto extends PickType(AutomationRunDto, [
  'id',
  'automationId',
  'targetDeviceId',
  'targetKind',
  'targetHostId',
  'targetContainerId',
  'targetProfileMode',
  'targetProfileName',
  'trigger',
  'draft',
  'status',
  'startedAt',
  'completedAt',
  'createdAt',
  'error',
] as const) {
  @ApiProperty()
  stepCount!: number;

  @ApiProperty()
  completedSteps!: number;

  @ApiProperty()
  failedSteps!: number;
}

class VirtualMachineMatchDto {
  @ApiProperty()
  @IsString()
  @MaxLength(128)
  hostId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(128)
  uuid!: string;
}

export class WorkflowRunHistoryQueryDto extends PickType(
  ListAutomationsGridQueryDto,
  [
    'ownerUserId',
    'page',
    'pageSize',
    'q',
    'targetDeviceId',
    'targetHostId',
    'sort',
  ] as const,
) {
  @ApiPropertyOptional({ enum: AutomationRunStatus })
  @IsOptional()
  @IsEnum(AutomationRunStatus)
  status?: AutomationRunStatus;

  @ApiPropertyOptional({ enum: AutomationRunTrigger })
  @IsOptional()
  @IsEnum(AutomationRunTrigger)
  trigger?: AutomationRunTrigger;

  @ApiPropertyOptional({
    type: [String],
    description: 'Visible devices whose display names match the search.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  matchingTargetIds?: string[];

  @ApiPropertyOptional({
    type: [VirtualMachineMatchDto],
    description:
      'Visible virtual machines whose display names match the search.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VirtualMachineMatchDto)
  matchingVirtualMachines?: VirtualMachineMatchDto[];

  @ApiPropertyOptional({
    description:
      'The nextCursor of the previous page. Pages after the first exclude runs that started later; page is ignored.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9_-]+$/)
  cursor?: string;
}

export class WorkflowRunHistoryPageDto {
  @ApiProperty({ type: [AutomationRunHistoryRowDto] })
  items!: AutomationRunHistoryRowDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  page!: number;
  @ApiProperty()
  pageSize!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pass as cursor to read the next page; null on the last page.',
  })
  nextCursor!: string | null;
}

export class AutomationAiRunHistoryDto {
  @ApiProperty({ type: AutomationRunDto })
  run!: AutomationRunDto;

  @ApiProperty({ type: AutomationRunEventDto, isArray: true })
  events!: AutomationRunEventDto[];
}
