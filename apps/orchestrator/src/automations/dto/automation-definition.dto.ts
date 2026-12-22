import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  workflowMachineTypes,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';

export class AutomationTagDto {
  @ApiProperty({ example: 'smoke' })
  name!: string;

  @ApiProperty({ example: '#0ea5e9' })
  color!: string;
}

class AutomationDefinitionMetadataDto {
  @ApiProperty({ example: 'Prepare app environment' })
  name!: string;

  @ApiPropertyOptional({ example: 'Optional notes' })
  description?: string;

  @ApiPropertyOptional({
    type: AutomationTagDto,
    isArray: true,
    example: [
      { name: 'smoke', color: '#0ea5e9' },
      { name: 'login', color: '#22c55e' },
    ],
  })
  tags?: AutomationTagDto[];
}

export class WorkflowValueInputDto {
  @ApiProperty()
  key!: string;

  @ApiProperty({ enum: ['text', 'secret'] })
  type!: 'text' | 'secret';

  @ApiPropertyOptional()
  required?: boolean;

  @ApiPropertyOptional({ description: 'Saved default for text inputs only.' })
  default?: string;
}

/** A machine to choose for each run. There is one for now. */
export class WorkflowMachineRequestDto {
  @ApiProperty()
  key!: string;

  @ApiProperty({
    enum: workflowMachineTypes,
    description: 'The type of machine the workflow runs on.',
  })
  type!: WorkflowMachineType;
}

class WorkflowInputDeclarationDto {
  @ApiProperty()
  key!: string;

  @ApiProperty({
    enum: ['text', 'secret', ...workflowMachineTypes],
    description:
      'A value, or the type of machine the workflow runs on, which is always required and has no default.',
  })
  type!: 'text' | 'secret' | WorkflowMachineType;

  @ApiPropertyOptional()
  required?: boolean;

  @ApiPropertyOptional({ description: 'Saved default for text inputs only.' })
  default?: string;
}

class AutomationDefinitionSpecDto {
  @ApiPropertyOptional({ type: WorkflowInputDeclarationDto, isArray: true })
  inputs?: WorkflowInputDeclarationDto[];

  @ApiProperty({ type: Object, isArray: true })
  steps!: unknown[];
}

export class AutomationDefinitionDto {
  @ApiProperty({ example: 'rebroid.io/automation/v3' })
  apiVersion!: string;

  @ApiProperty({ example: 'Workflow' })
  kind!: string;

  @ApiProperty({ type: AutomationDefinitionMetadataDto })
  metadata!: AutomationDefinitionMetadataDto;

  @ApiProperty({ type: AutomationDefinitionSpecDto })
  spec!: AutomationDefinitionSpecDto;
}
