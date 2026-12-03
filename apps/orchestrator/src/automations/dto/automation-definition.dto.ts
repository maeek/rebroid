import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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

export class WorkflowInputDeclarationDto {
  @ApiProperty()
  key!: string;

  @ApiProperty({ enum: ['text', 'secret'] })
  type!: 'text' | 'secret';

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
  @ApiProperty({ example: 'rebroid.io/automation/v2' })
  apiVersion!: string;

  @ApiProperty({ example: 'AndroidAutomation' })
  kind!: string;

  @ApiProperty({ type: AutomationDefinitionMetadataDto })
  metadata!: AutomationDefinitionMetadataDto;

  @ApiProperty({ type: AutomationDefinitionSpecDto })
  spec!: AutomationDefinitionSpecDto;
}
