import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  type ApiPropertyOptions,
  getSchemaPath,
} from '@nestjs/swagger';

export class ServiceHealthDto {
  @ApiProperty()
  ok!: boolean;

  @ApiProperty({ enum: ['healthy', 'unhealthy', 'offline', 'disabled'] })
  status!: 'healthy' | 'unhealthy' | 'offline' | 'disabled';

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  details?: Record<string, unknown>;
}

class OrchestratorDiagnosticsServicesDto {
  @ApiProperty({ type: ServiceHealthDto })
  orchestrator!: ServiceHealthDto;

  @ApiProperty({ type: ServiceHealthDto })
  docker!: ServiceHealthDto;

  @ApiProperty({ type: ServiceHealthDto })
  runtime!: ServiceHealthDto;

  @ApiProperty({ type: ServiceHealthDto })
  display!: ServiceHealthDto;

  @ApiProperty({ type: ServiceHealthDto })
  firewall!: ServiceHealthDto;

  @ApiProperty({ type: ServiceHealthDto })
  ocr!: ServiceHealthDto;
}

/**
 * The built-in services are fixed. Optional backends add their entries under
 * their own key while their feature is on: a map of entry id to health, such
 * as one entry per host.
 */
const servicesSchema = {
  required: true,
  allOf: [
    { $ref: getSchemaPath(OrchestratorDiagnosticsServicesDto) },
    {
      type: 'object',
      additionalProperties: {
        oneOf: [
          { $ref: getSchemaPath(ServiceHealthDto) },
          {
            type: 'object',
            additionalProperties: { $ref: getSchemaPath(ServiceHealthDto) },
          },
        ],
      },
    },
  ],
} as unknown as ApiPropertyOptions;

export type OrchestratorDiagnosticsServices =
  OrchestratorDiagnosticsServicesDto &
    Record<string, ServiceHealthDto | Record<string, ServiceHealthDto>>;

@ApiExtraModels(ServiceHealthDto, OrchestratorDiagnosticsServicesDto)
export class OrchestratorDiagnosticsDto {
  @ApiProperty()
  ok!: boolean;

  @ApiProperty()
  docker!: boolean;

  @ApiProperty()
  runtime!: boolean;

  @ApiProperty()
  display!: boolean;

  @ApiProperty()
  firewall!: boolean;

  @ApiProperty()
  ocr!: boolean;

  @ApiProperty(servicesSchema)
  services!: OrchestratorDiagnosticsServices;
}
