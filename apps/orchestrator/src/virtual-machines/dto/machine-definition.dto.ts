import {
  ApiProperty,
  ApiPropertyOptional,
  type SchemaObject,
} from '@nestjs/swagger';
import type { UpdateMachineDefinition } from '@rebroid/core/virtual-machines/definition';
import { deviceKinds } from '@rebroid/core/virtual-machines/limits';
import type {
  DefinitionAppliesAt,
  DefinitionDeviceKind,
  DefinitionFields,
  DefinitionDeviceOperation,
  MachineDefinition,
  MachineDefinitionChange,
} from '@rebroid/libvirt-adapter/contracts';
import type { MachineDefinitionUpdate } from '../definition/machine-definition.service';

const appliesAt = ['next-start', 'already'] as const;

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

  @ApiProperty({ enum: deviceKinds })
  kind!: (typeof deviceKinds)[number];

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

const toOperation = (
  dto: UpdateMachineDefinition['devices'][number],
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

export const machineDefinitionChange = ({
  devices,
  ...change
}: UpdateMachineDefinition): MachineDefinitionChange => ({
  ...change,
  devices: devices.map(toOperation),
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
