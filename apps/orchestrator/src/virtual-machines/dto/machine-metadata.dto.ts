import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  machineMetadataLimits,
  type MachineAnnotation,
} from '../metadata/machine-metadata.rules';

const { maxTags, maxTagLength, maxNoteLength, maxUserIdLength } =
  machineMetadataLimits;

export class UpdateMachineMetadataDto {
  @ApiProperty({
    type: String,
    isArray: true,
    maxItems: maxTags,
    description: `Replaces the tags. At most ${maxTags}, each 1 to ${maxTagLength} characters; surrounding spaces are trimmed and repeats dropped.`,
  })
  @IsArray()
  @ArrayMaxSize(maxTags)
  @IsString({ each: true })
  @Length(1, maxTagLength, { each: true })
  tags!: string[];

  @ApiProperty({
    maxLength: maxNoteLength,
    description: `Replaces the note. At most ${maxNoteLength} characters; an empty string clears it.`,
  })
  @IsString()
  @MaxLength(maxNoteLength)
  note!: string;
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
}

export const machineAnnotationDto = (
  hostId: string,
  uuid: string,
  { ownerUserId, tags, note }: MachineAnnotation,
): MachineAnnotationDto => ({
  hostId,
  uuid,
  ownerUserId,
  tags: [...tags],
  note,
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
