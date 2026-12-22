import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  engineUnavailableReasons,
  type EngineUnavailableReason,
} from './engine-read';

export class EngineReadDto {
  @ApiPropertyOptional({
    enum: engineUnavailableReasons,
    description: 'Why the container engine was not read. Absent when it was.',
  })
  unavailable?: EngineUnavailableReason;
}
