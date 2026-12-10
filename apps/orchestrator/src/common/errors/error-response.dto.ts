import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  orchestratorErrorCodes,
  type OrchestratorErrorCode,
} from './error-codes';

/** The body of every orchestrator error response. */
export class OrchestratorErrorResponseDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({ enum: orchestratorErrorCodes })
  code!: OrchestratorErrorCode;

  @ApiProperty({ example: 'Wait for the current start to finish.' })
  message!: string;

  @ApiPropertyOptional({ type: [String], example: ['name'] })
  fields?: string[];

  @ApiPropertyOptional()
  retryable?: boolean;
}
