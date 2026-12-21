import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from './xml-document';

export type DeviceOptionMap = Record<string, string[]>;

/** The settings libvirt's domain capabilities report, mapped to domain XML field paths. */
const enumPaths: Record<string, Record<string, string>> = {
  disk: { diskDevice: 'disk.device', bus: 'disk.target.bus' },
  graphics: { type: 'graphics.type' },
  video: { modelType: 'video.model.type' },
  hostdev: {
    mode: 'hostdev.mode',
    startupPolicy: 'hostdev.startupPolicy',
    subsysType: 'hostdev.type.subsystem',
    capsType: 'hostdev.type.capabilities',
    pciBackend: 'hostdev.driver.name',
    iommufd: 'hostdev.driver.iommufd',
  },
  rng: { model: 'rng.model', backendModel: 'rng.backend.model' },
  filesystem: { driverType: 'filesystem.driver.type' },
  tpm: {
    model: 'tpm.model',
    backendModel: 'tpm.backend.type',
    backendVersion: 'tpm.backend.version',
  },
  redirdev: { bus: 'redirdev.bus' },
  channel: { type: 'channel.type' },
  crypto: {
    model: 'crypto.model',
    type: 'crypto.type',
    backendModel: 'crypto.backend.model',
  },
  interface: { backendType: 'interface.backend.type' },
  panic: { model: 'panic.model' },
  sound: { model: 'sound.model' },
  input: { type: 'input.type', bus: 'input.bus' },
  controller: { type: 'controller.type', model: 'controller.model' },
  memballoon: { model: 'memballoon.model' },
  vsock: { model: 'vsock.model' },
  iommu: { model: 'iommu.model' },
  watchdog: { model: 'watchdog.model', action: 'watchdog.action' },
  audio: { type: 'audio.type' },
};

/** The capability paths of each device element, such as `video.model.type` for `<video>`. */
export const deviceCapabilityPaths: Readonly<
  Record<string, readonly string[]>
> = Object.fromEntries(
  Object.entries(enumPaths).map(([kind, fields]) => [
    kind,
    Object.values(fields),
  ]),
);

/** Only pass machine-specific arguments present in the stored domain XML. */
export function domainCapabilityArgs(xml: string) {
  const root = parseXml(xml, 'domain').root;
  const os = firstChild(root, 'os');
  const type = os ? firstChild(os, 'type') : null;
  const devices = firstChild(root, 'devices');
  return {
    emulatorbin: devices ? textOf(firstChild(devices, 'emulator')) : null,
    arch: type ? attribute(type, 'arch') : null,
    machine: type ? attribute(type, 'machine') : null,
    virttype: attribute(root, 'type'),
    flags: 0,
  };
}

export function readDomainDeviceOptions(xml: string): DeviceOptionMap {
  const root = parseXml(xml, 'domainCapabilities').root;
  const devices = firstChild(root, 'devices');
  const result: DeviceOptionMap = {};
  if (devices)
    for (const device of childElements(devices)) {
      const fields = Object.hasOwn(enumPaths, device.tagName)
        ? enumPaths[device.tagName]
        : undefined;
      if (!fields) continue;
      const supported = attribute(device, 'supported');
      if (supported === 'no') {
        // An explicit refusal is different from an older daemon that does not report a field.
        for (const path of Object.values(fields)) result[path] = [];
        continue;
      }
      if (supported !== 'yes') continue;
      for (const entry of childElements(device, 'enum')) {
        const name = attribute(entry, 'name');
        const path =
          name && Object.hasOwn(fields, name) ? fields[name] : undefined;
        if (path)
          result[path] = [
            ...new Set(
              childElements(entry, 'value')
                .map(textOf)
                .filter((value): value is string => !!value),
            ),
          ];
      }
    }
  const cpu = firstChild(root, 'cpu');
  if (cpu) {
    const modes = childElements(cpu, 'mode')
      .filter((mode) => attribute(mode, 'supported') === 'yes')
      .map((mode) => attribute(mode, 'name'))
      .filter((name): name is string => !!name);
    if (childElements(cpu, 'mode').length) result['cpu.mode'] = modes;
  }
  return result;
}
