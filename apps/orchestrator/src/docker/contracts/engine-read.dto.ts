import { ApiPropertyOptional } from '@nestjs/swagger';
import { engineUnavailableSchema } from '@rebroid/core/contracts/shared-answers';
import type { EngineUnavailableReason } from './engine-read';

export class EngineReadDto {
  @ApiPropertyOptional({
    enum: engineUnavailableSchema.options,
    description: engineUnavailableSchema.description,
  })
  unavailable?: EngineUnavailableReason;
}
