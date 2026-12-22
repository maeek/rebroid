import { ApiProperty } from '@nestjs/swagger';
import {
  machineIconKeys,
  type MachineIconKey,
} from '@rebroid/core/machines/icons';
import type { MachineAnnotation } from '../metadata/machine-metadata.rules';

export class MachineAnnotationDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() uuid!: string;
  @ApiProperty({ type: String, nullable: true }) ownerUserId!: string | null;
  @ApiProperty({ type: String, isArray: true }) tags!: string[];
  @ApiProperty() note!: string;
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: machineIconKeys })
  icon!: MachineIconKey | null;
}

export const machineAnnotationDto = (
  hostId: string,
  uuid: string,
  { ownerUserId, tags, note, displayName, icon }: MachineAnnotation,
): MachineAnnotationDto => ({
  hostId,
  uuid,
  ownerUserId,
  tags: [...tags],
  note,
  displayName,
  icon,
});

export class ClearedMachineOwnersDto {
  @ApiProperty({ minimum: 0, description: 'Machines that lost their owner.' })
  cleared!: number;
}
