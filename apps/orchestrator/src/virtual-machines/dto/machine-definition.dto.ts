import {
  ApiProperty,
  ApiPropertyOptional,
  type SchemaObject,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  definitionDeviceKinds,
  type DefinitionAppliesAt,
  type DefinitionDeviceKind,
  type DefinitionFields,
  type DefinitionDeviceOperation,
  type MachineDefinition,
  type MachineDefinitionChange,
} from '../../libvirt/contracts/libvirt-machine-definition';
import type { MachineDefinitionUpdate } from '../definition/machine-definition.service';

const appliesAt = ['next-start', 'already'] as const;
const operations = ['add', 'update', 'remove'] as const;

const fieldsSchema: { type: 'object'; additionalProperties: SchemaObject } = {
  type: 'object',
  additionalProperties: {
    oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
    nullable: true,
  },
};

export class MachineDefinitionResourcesDto {
  @ApiProperty({ type: Number, nullable: true }) vcpus!: number | null;
  @ApiProperty({ type: Number, nullable: true }) memoryMiB!: number | null;
}

export class MachineDefinitionDeviceDto {
  @ApiProperty({
    description:
      'Stable while the device keeps its identity: `disk:<target>`, `interface:<mac>` or `<kind>:<index>`.',
  })
  id!: string;

  @ApiProperty({ enum: definitionDeviceKinds })
  kind!: DefinitionDeviceKind;

  @ApiProperty({ description: 'One line that names the device.' })
  summary!: string;

  @ApiProperty({
    ...fieldsSchema,
    description:
      'The device’s typed fields; all of its kind’s fields are present, null where they do not apply. Disk: `device`, `target`, `bus`, `format`, `sourceType` (`file`, `volume`, `none`, `other`), `file`, `pool`, `volume`, `readOnly`, and I/O limits per second `totalBytesSec`, `readBytesSec`, `writeBytesSec`, `totalIopsSec`, `readIopsSec`, `writeIopsSec` (null: no limit; a total limit excludes the read and write limits of its measure; administrators only). Interface: `mac`, `sourceType` (`network`, `bridge`, `other`), `network`, `bridge`, `model`. Graphics: `type` (`vnc`, `spice`), `listen` (`address`, `socket`, `none`, `other`), `address`, `port` (null: automatic). `other` is read-only.',
  })
  fields!: DefinitionFields;

  @ApiProperty({
    description: 'The device’s own XML fragment, without a console password.',
  })
  xml!: string;
}

export class MachineDefinitionDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  @IsOptional()
  @IsObject()
  tuning?: Record<string, string>;

  @ApiProperty({
    description:
      'A hash of the stored definition. Send it back as `expectedRevision`; any change to the definition changes it.',
  })
  revision!: string;

  @ApiProperty({ type: MachineDefinitionResourcesDto })
  resources!: MachineDefinitionResourcesDto;

  @ApiProperty({ type: [MachineDefinitionDeviceDto] })
  devices!: MachineDefinitionDeviceDto[];

  @ApiProperty({
    description:
      'False for a transient machine, which has no stored definition to edit.',
  })
  persistent!: boolean;

  @ApiProperty({ description: 'Whether the machine runs now.' })
  running!: boolean;
}

export const machineDefinitionDto = (
  definition: MachineDefinition,
): MachineDefinitionDto => ({
  revision: definition.revision,
  tuning: definition.tuning,
  resources: { vcpus: definition.vcpus, memoryMiB: definition.memoryMiB },
  devices: definition.devices,
  persistent: definition.persistent,
  running: definition.running,
});

export class MachineDefinitionUpdateResponseDto extends MachineDefinitionDto {
  @ApiProperty({
    enum: appliesAt,
    description:
      '`next-start`: the machine runs and gets the change at its next start; Rebroid never restarts it. `already`: the machine is shut off or nothing changed.',
  })
  appliesAt!: DefinitionAppliesAt;
}

export const machineDefinitionUpdateDto = ({
  definition,
  appliesAt: when,
}: MachineDefinitionUpdate): MachineDefinitionUpdateResponseDto => ({
  ...machineDefinitionDto(definition),
  appliesAt: when,
});

export class MachineDefinitionResourcesInputDto {
  @ApiProperty({ description: 'From 1 to 512.' })
  @IsInt()
  vcpus!: number;

  @ApiProperty({ description: 'From 16 to 4194304 MiB.' })
  @IsInt()
  memoryMiB!: number;
}

export class MachineDeviceOperationDto {
  @ApiProperty({ enum: operations })
  @IsIn(operations)
  op!: (typeof operations)[number];

  @ApiPropertyOptional({
    description:
      'The id of the device to `update` or `remove`, as read. For `add`: a name for the draft that errors refer to (`new:<index>` without one).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  id?: string;

  @ApiPropertyOptional({
    enum: definitionDeviceKinds,
    description: 'The kind of the device to `add`.',
  })
  @IsOptional()
  @IsIn(definitionDeviceKinds)
  kind?: DefinitionDeviceKind;

  @ApiPropertyOptional({
    ...fieldsSchema,
    description:
      'Fields for disks, interfaces and graphics. Other kinds require XML. An `update` changes only the fields it names; an `add` starts from the kind’s defaults. The id field (disk `target`, interface `mac`) is set when adding and cannot change.',
  })
  @IsOptional()
  @IsObject()
  fields?: Record<string, unknown>;

  @ApiPropertyOptional({
    maxLength: 16384,
    description:
      'The device’s whole XML fragment, instead of `fields`. It must keep the device’s kind and id.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16384)
  xml?: string;
}

export class DiscardPendingDefinitionDto {
  @ApiProperty({
    description: 'The `revision` of the stored definition the caller read.',
  })
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  expectedRevision!: string;
}

export class UpdateMachineDefinitionDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  @IsOptional()
  @IsObject()
  tuning?: Record<string, string>;

  @ApiProperty({
    description: 'The `revision` of the definition the change is based on.',
  })
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  expectedRevision!: string;

  @ApiPropertyOptional({ maxLength: 1048576 })
  @IsOptional()
  @IsString()
  @MaxLength(1048576)
  domainXml?: string;

  @ApiPropertyOptional({ type: MachineDefinitionResourcesInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => MachineDefinitionResourcesInputDto)
  resources?: MachineDefinitionResourcesInputDto;

  @ApiProperty({ type: [MachineDeviceOperationDto], maxItems: 64 })
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => MachineDeviceOperationDto)
  devices!: MachineDeviceOperationDto[];
}

const toOperation = (
  dto: MachineDeviceOperationDto,
): DefinitionDeviceOperation => {
  if (dto.op === 'add') {
    return {
      op: 'add',
      // The draft's name is also a label in errors: keep it plain.
      ...(dto.id === undefined ? {} : { clientId: dto.id }),
      kind: dto.kind as DefinitionDeviceKind,
      ...(dto.fields === undefined ? {} : { fields: dto.fields }),
      ...(dto.xml === undefined ? {} : { xml: dto.xml }),
    };
  }
  if (dto.op === 'update') {
    return {
      op: 'update',
      id: dto.id ?? '',
      ...(dto.fields === undefined ? {} : { fields: dto.fields }),
      ...(dto.xml === undefined ? {} : { xml: dto.xml }),
    };
  }
  return { op: 'remove', id: dto.id ?? '' };
};

export const machineDefinitionChange = (
  dto: UpdateMachineDefinitionDto,
): MachineDefinitionChange => ({
  expectedRevision: dto.expectedRevision,
  ...(dto.domainXml === undefined ? {} : { domainXml: dto.domainXml }),
  ...(dto.tuning ? { tuning: dto.tuning } : {}),
  ...(dto.resources === undefined ? {} : { resources: dto.resources }),
  devices: dto.devices.map(toOperation),
});

export class MachineHostDeviceDto {
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['pci', 'usb', 'mdev'] }) type!: 'pci' | 'usb' | 'mdev';
  @ApiProperty() source!: string;
}

export class MachineDefinitionPreviewDto {
  @ApiProperty() xml!: string;
  @ApiProperty({ type: MachineDefinitionDto })
  definition!: MachineDefinitionDto;
}
