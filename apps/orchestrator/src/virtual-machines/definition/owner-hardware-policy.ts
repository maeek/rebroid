import {
  type DefinitionDeviceKind,
  type DefinitionError,
  type FieldDeviceKind,
  type MachineDefinition,
  type MachineDefinitionChange,
  supportsDeviceFields,
} from '@rebroid/libvirt-adapter/contracts';

/**
 * The device settings a machine's owner may change, next to its processors and
 * memory. Everything else decides what a device reaches on the host, how the
 * host reads it or how much of the host it may use, so it is an
 * administrator's: a file, volume, network or listen address can be another
 * machine's, a guest writes the header of the image whose format is changed,
 * and a shared installation image must stay a read-only CD-ROM. A field that
 * is not named here is refused, so a new one starts as an administrator's.
 */
export const ownerDeviceFields: Readonly<
  Record<FieldDeviceKind, readonly string[]>
> = {
  disk: ['bus'],
  interface: ['model'],
  graphics: ['type'],
};

/**
 * The parts of a change that an owner-scoped caller may not make to `current`.
 * The caller applies the change to the same revision of the definition.
 */
export const refusedForOwner = (
  change: MachineDefinitionChange,
  current: MachineDefinition,
): DefinitionError[] => {
  const kinds = new Map<string, DefinitionDeviceKind>(
    current.devices.map((device) => [device.id, device.kind]),
  );
  const errors: DefinitionError[] = [];
  const refuse = (deviceId: string | null, field: string | null = null) =>
    errors.push({ deviceId, field, code: 'rejected' });

  if (change.tuning || change.domainXml !== undefined) refuse(null);
  for (const operation of change.devices) {
    // A new device connects to something, if only by its defaults.
    if (operation.op === 'add') {
      refuse(operation.clientId ?? null);
      continue;
    }
    const kind = kinds.get(operation.id);
    if (kind === undefined) {
      errors.push({ deviceId: operation.id, field: null, code: 'not_found' });
      continue;
    }
    if (!supportsDeviceFields(kind)) {
      refuse(operation.id);
      continue;
    }
    if (operation.op === 'remove') continue;
    if (operation.xml !== undefined) refuse(operation.id);
    for (const field of Object.keys(operation.fields ?? {})) {
      if (!ownerDeviceFields[kind].includes(field)) refuse(operation.id, field);
    }
  }
  return errors;
};
