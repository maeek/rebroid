import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  machineIconKeys,
  type MachineIconKey,
} from '@rebroid/core/machines/icons';
import {
  machineMetadataLimits,
  type MachineAnnotation,
} from '../metadata/machine-metadata.rules';

const {
  maxTags,
  maxTagLength,
  maxNoteLength,
  maxUserIdLength,
  maxDisplayNameLength,
} = machineMetadataLimits;

export class UpdateMachineMetadataDto {
  @ApiProperty({
    required: false,
    type: String,
    isArray: true,
    maxItems: maxTags,
    description: `Replaces the tags; left out, they stay. At most ${maxTags}, each 1 to ${maxTagLength} characters; surrounding spaces are trimmed and repeats dropped.`,
  })
  @ValidateIf((dto: UpdateMachineMetadataDto) => dto.tags !== undefined)
  @IsArray()
  @ArrayMaxSize(maxTags)
  @IsString({ each: true })
  @Length(1, maxTagLength, { each: true })
  tags?: string[];

  @ApiProperty({
    required: false,
    maxLength: maxNoteLength,
    description: `Replaces the note; left out, it stays. At most ${maxNoteLength} characters; an empty string clears it.`,
  })
  @ValidateIf((dto: UpdateMachineMetadataDto) => dto.note !== undefined)
  @IsString()
  @MaxLength(maxNoteLength)
  note?: string;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: maxDisplayNameLength,
    description: `Sets the name Rebroid shows for the machine; left out, it stays; null shows the libvirt name again. 1 to ${maxDisplayNameLength} characters after trimming.`,
  })
  @ValidateIf(
    (dto: UpdateMachineMetadataDto) =>
      dto.displayName !== undefined && dto.displayName !== null,
  )
  @IsString()
  @Length(1, maxDisplayNameLength)
  displayName?: string | null;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    enum: machineIconKeys,
    description:
      'Sets the machine icon; left out, it stays; null shows the generic desktop icon.',
  })
  @ValidateIf(
    (dto: UpdateMachineMetadataDto) =>
      dto.icon !== undefined && dto.icon !== null,
  )
  @IsIn(machineIconKeys)
  icon?: MachineIconKey | null;
}

export class AssignMachineOwnerDto {
  @ApiProperty({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: maxUserIdLength,
    description:
      'The user who owns the machine from now on, or null for no owner.',
  })
  @ValidateIf((dto: AssignMachineOwnerDto) => dto.ownerUserId !== null)
  @IsString()
  @Length(1, maxUserIdLength)
  @Matches(/^\S(?:.*\S)?$/)
  ownerUserId!: string | null;
}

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

export class ClearMachineOwnersDto {
  @ApiProperty({
    type: 'array',
    minItems: 1,
    maxItems: 256,
    items: { type: 'string', minLength: 1, maxLength: maxUserIdLength },
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(256)
  @IsString({ each: true })
  @Length(1, maxUserIdLength, { each: true })
  @Matches(/^\S(?:.*\S)?$/, { each: true })
  ownerUserIds!: string[];
}

export class ClearedMachineOwnersDto {
  @ApiProperty({ minimum: 0, description: 'Machines that lost their owner.' })
  cleared!: number;
}
