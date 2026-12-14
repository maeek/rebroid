import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GappsStepDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  label!: string;

  @ApiPropertyOptional()
  cacheable?: boolean;
}

/** Serializable description only. Executable steps always come from the registry. */
export class GappsWorkflowDto {
  @ApiProperty()
  builderId!: string;

  @ApiProperty()
  sourceName!: string;

  @ApiProperty()
  sourceLink!: string;

  @ApiPropertyOptional()
  components?: string;

  @ApiProperty({ type: GappsStepDto, isArray: true })
  steps!: GappsStepDto[];
}
