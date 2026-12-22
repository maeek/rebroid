import type {
  DiskDevice,
  DiskSource,
  GraphicsListen,
  MachineDisk,
  MachineFirmware,
  MachineGraphics,
  MachineInterface,
  NetworkAttachment,
} from '../contracts/libvirt-machine';
import {
  parseLightXml,
  lightAttribute as attribute,
  lightChildren as childElements,
  lightFirst as firstChild,
  lightText as textOf,
  type LightElement as Element,
} from '../xml/light-xml';
import { bytesFromText, integerOf } from '../xml/xml-quantities';

/** What the summaries and details take from a machine's XML. Unknown elements are ignored. */
export interface MachineXmlFacts {
  vcpus: number | null;
  memoryBytes: number | null;
  firmware: MachineFirmware;
  /** The libosinfo id virt-manager records, such as `http://ubuntu.com/ubuntu/24.04`. */
  osId: string | null;
  disks: MachineDisk[];
  interfaces: MachineInterface[];
  graphics: MachineGraphics[];
}

const bytesOfElement = (
  element: Element | null,
  defaultUnit: string,
): number | null =>
  bytesFromText(
    textOf(element),
    element && attribute(element, 'unit'),
    defaultUnit,
  );

const DISK_DEVICES: readonly string[] = ['disk', 'cdrom', 'floppy', 'lun'];

const readVcpus = (root: Element): number | null => {
  const vcpu = firstChild(root, 'vcpu');
  if (!vcpu) return null;
  return integerOf(attribute(vcpu, 'current')) ?? integerOf(textOf(vcpu));
};

/** The libosinfo id under `<metadata>`, whatever prefix the document binds to its namespace. */
const readOsId = (root: Element): string | null => {
  const metadata = firstChild(root, 'metadata');
  if (!metadata) return null;
  const isNamed = (element: Element, local: string) =>
    element.name === local || element.name.endsWith(`:${local}`);
  for (const info of childElements(metadata)) {
    if (!isNamed(info, 'libosinfo')) continue;
    const os = childElements(info).find((child) => isNamed(child, 'os'));
    const id = os && attribute(os, 'id');
    if (id) return id;
  }
  return null;
};

const readFirmware = (root: Element): MachineFirmware => {
  const os = firstChild(root, 'os');
  if (!os) return { type: 'bios', secureBoot: false };
  const loader = firstChild(os, 'loader');
  const uefi =
    attribute(os, 'firmware') === 'efi' ||
    (loader !== null && attribute(loader, 'type') === 'pflash') ||
    firstChild(os, 'nvram') !== null;
  const firmwareFeatures = childElements(
    firstChild(os, 'firmware') ?? os,
    'feature',
  );
  const secureBoot =
    (loader !== null && attribute(loader, 'secure') === 'yes') ||
    firmwareFeatures.some(
      (feature) =>
        attribute(feature, 'name') === 'secure-boot' &&
        attribute(feature, 'enabled') === 'yes',
    );
  return { type: uefi ? 'uefi' : 'bios', secureBoot: uefi && secureBoot };
};

const readDiskSource = (disk: Element): DiskSource | null => {
  const source = firstChild(disk, 'source');
  if (!source) return null;
  const type = attribute(disk, 'type');
  const path = (name: string) => attribute(source, name);
  if (type === 'file' && path('file')) {
    return { kind: 'file', path: path('file') as string };
  }
  if (type === 'block' && path('dev')) {
    return { kind: 'block', path: path('dev') as string };
  }
  if (type === 'dir' && path('dir')) {
    return { kind: 'directory', path: path('dir') as string };
  }
  if (type === 'volume' && path('pool') && path('volume')) {
    return {
      kind: 'volume',
      pool: path('pool') as string,
      volume: path('volume') as string,
    };
  }
  if (type === 'network' && path('protocol')) {
    return {
      kind: 'network',
      protocol: path('protocol') as string,
      name: path('name'),
    };
  }
  return { kind: 'other' };
};

const readDisks = (devices: Element): MachineDisk[] =>
  childElements(devices, 'disk').map((disk) => {
    const device = attribute(disk, 'device') ?? 'disk';
    const target = firstChild(disk, 'target');
    return {
      target: (target && attribute(target, 'dev')) ?? '',
      bus: target ? attribute(target, 'bus') : null,
      device: (DISK_DEVICES.includes(device) ? device : 'disk') as DiskDevice,
      source: readDiskSource(disk),
    };
  });

const readAttachment = (nic: Element): NetworkAttachment => {
  const type = attribute(nic, 'type') ?? 'unknown';
  const source = firstChild(nic, 'source');
  const named = (name: string) => (source ? attribute(source, name) : null);
  if (type === 'network' && named('network')) {
    return { kind: 'network', network: named('network') as string };
  }
  if (type === 'bridge' && named('bridge')) {
    return { kind: 'bridge', bridge: named('bridge') as string };
  }
  if (type === 'direct' && named('dev')) {
    return { kind: 'direct', device: named('dev') as string };
  }
  return { kind: 'other', type };
};

const readInterfaces = (devices: Element): MachineInterface[] =>
  childElements(devices, 'interface').map((nic) => {
    const mac = firstChild(nic, 'mac');
    const model = firstChild(nic, 'model');
    return {
      mac: (mac && attribute(mac, 'address')) ?? '',
      model: model ? attribute(model, 'type') : null,
      attachment: readAttachment(nic),
    };
  });

const readListen = (graphics: Element): GraphicsListen => {
  const port = integerOf(attribute(graphics, 'port'));
  const listen = firstChild(graphics, 'listen');
  const type = listen ? attribute(listen, 'type') : null;
  if (listen && type === 'socket') {
    return { kind: 'socket', path: attribute(listen, 'socket') };
  }
  if (listen && type === 'network' && attribute(listen, 'network')) {
    return { kind: 'network', network: attribute(listen, 'network') as string };
  }
  if (listen && type === 'none') return { kind: 'none' };
  const address =
    (listen && attribute(listen, 'address')) ?? attribute(graphics, 'listen');
  if (address) return { kind: 'address', address, port };
  const socket = attribute(graphics, 'socket');
  return socket ? { kind: 'socket', path: socket } : { kind: 'none' };
};

const readGraphics = (devices: Element): MachineGraphics[] =>
  childElements(devices, 'graphics').map((graphics) => ({
    type: attribute(graphics, 'type') ?? 'unknown',
    listen: readListen(graphics),
  }));

/**
 * Reads a machine's XML into the facts the contracts hold. Throws
 * `XmlParseError` for text that is not XML; a document that lacks the
 * elements just yields empty facts.
 */
export const readMachineXml = (xml: string): MachineXmlFacts =>
  readMachineFacts(parseLightXml(xml, 'domain'));

/** Reads the machine facts from an already parsed `<domain>` element. */
const readMachineFacts = (root: Element): MachineXmlFacts => {
  const devices = firstChild(root, 'devices');
  return {
    vcpus: readVcpus(root),
    memoryBytes: bytesOfElement(firstChild(root, 'memory'), 'KiB'),
    firmware: readFirmware(root),
    osId: readOsId(root),
    disks: devices ? readDisks(devices) : [],
    interfaces: devices ? readInterfaces(devices) : [],
    graphics: devices ? readGraphics(devices) : [],
  };
};
