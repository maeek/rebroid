import type {
  MachineDefinition as MachineDefinitionAnswer,
  MachineDefinitionUpdateResponse,
  UpdateMachineDefinition,
} from '@rebroid/core/virtual-machines/definition';
import type {
  DefinitionDeviceKind,
  DefinitionDeviceOperation,
  MachineDefinition,
  MachineDefinitionChange,
} from '@rebroid/libvirt-adapter/contracts';
import type { MachineDefinitionUpdate } from '../definition/machine-definition.service';

export const machineDefinitionDto = (
  definition: MachineDefinition,
): MachineDefinitionAnswer => ({
  revision: definition.revision,
  tuning: definition.tuning,
  resources: { vcpus: definition.vcpus, memoryMiB: definition.memoryMiB },
  devices: definition.devices,
  persistent: definition.persistent,
  running: definition.running,
});

export const machineDefinitionUpdateDto = ({
  definition,
  appliesAt,
}: MachineDefinitionUpdate): MachineDefinitionUpdateResponse => ({
  ...machineDefinitionDto(definition),
  appliesAt,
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
