import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { AutomationOwnerDto } from './automation-request-target.dto';
import { IsWorkflowTarget, workflowTargetOpenApi } from './workflow-target';

/** One workflow step tried on a machine, without a stored workflow. */
export class RunAutomationStepDto extends AutomationOwnerDto {
  @ApiPropertyOptional({ example: '98a530d6-a45d-466a-9cb4-c023067c4971' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetDeviceId?: string;

  @ApiPropertyOptional({
    ...workflowTargetOpenApi,
    description:
      'The machine to try the step on, instead of targetDeviceId. Containers are refused. attachmentId is for devices only.',
  })
  @IsOptional()
  @IsWorkflowTarget()
  target?: WorkflowTargetRef;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsString()
  @MaxLength(36)
  attachmentId?: string;

  @ApiProperty({ example: 'android.tap' })
  @IsString()
  @MaxLength(120)
  @Matches(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/i)
  uses!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: { x: '5%', y: '5%' },
  })
  @IsObject()
  with!: Record<string, unknown>;

  @ApiPropertyOptional({ minimum: 1000, maximum: 300000 })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(300_000)
  timeoutMs?: number;
}
