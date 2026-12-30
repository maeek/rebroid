import type { Element } from '@xmldom/xmldom';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  removeElement,
  serializeElement,
  type XmlDocument,
} from '../xml/xml-document';

/** A disc: a volume by the name of its pool, as the domain XML has it. */
export interface DriveMedia {
  pool: string;
  volume: string;
}

/** A machine starts without a disc whose volume is gone. */
const mediaSource = (
  document: XmlDocument,
  { pool, volume }: DriveMedia,
): Element =>
  document.createElement('source', { pool, volume, startupPolicy: 'optional' });

const disksOf = (root: Element): Element[] => {
  const devices = firstChild(root, 'devices');
  return devices ? childElements(devices, 'disk') : [];
};

const targetOf = (disk: Element): string | null => {
  const target = firstChild(disk, 'target');
  return target ? attribute(target, 'dev') : null;
};

/**
 * The `<disk>` of the CD drive `target` with another disc, or empty. Null when
 * the domain has no such CD drive. The rest of the drive stays, because
 * libvirt refuses an update that changes more than the disc.
 */
export const withMedia = (
  xml: string,
  target: string,
  media: DriveMedia | null,
): string | null => {
  const document = parseXml(xml, 'domain');
  const drive = disksOf(document.root).find(
    (disk) =>
      attribute(disk, 'device') === 'cdrom' && targetOf(disk) === target,
  );
  if (!drive) return null;
  for (const name of ['source', 'backingStore']) {
    childElements(drive, name).forEach(removeElement);
  }
  drive.setAttribute('type', media ? 'volume' : 'file');
  const driver = firstChild(drive, 'driver');
  driver?.setAttribute('type', 'raw');
  if (media) drive.appendChild(mediaSource(document, media));
  return serializeElement(drive);
};

const cdTargets = (xml: string): (string | null)[] =>
  disksOf(parseXml(xml, 'domain').root)
    .filter((disk) => attribute(disk, 'device') === 'cdrom')
    .map(targetOf);

/** The CD drive that the stored definition has and the running machine does not. */
export const waitingDriveOf = (stored: string, live: string): string | null => {
  const present = cdTargets(live);
  return cdTargets(stored).find((target) => !present.includes(target)) ?? null;
};

/** The bus of a new CD drive and the start of its name, which every guest has a driver for. */
const driveBusOf = (root: Element): { bus: string; prefix: string } => {
  const os = firstChild(root, 'os');
  const type = os && firstChild(os, 'type');
  const arch = type ? attribute(type, 'arch') : null;
  const machine = type ? (attribute(type, 'machine') ?? '') : '';
  if (arch !== 'x86_64' && arch !== 'i686')
    return { bus: 'scsi', prefix: 'sd' };
  return /^pc(?:-i440fx|$)/.test(machine)
    ? { bus: 'ide', prefix: 'hd' }
    : { bus: 'sata', prefix: 'sd' };
};

/** The `<disk>` of a further CD drive for the domain, with a disc in it. */
export const newDriveXml = (xml: string, media: DriveMedia): string => {
  const document = parseXml(xml, 'domain');
  const { bus, prefix } = driveBusOf(document.root);
  const taken = new Set(disksOf(document.root).map(targetOf));
  // An IDE machine has room for four drives.
  const letters = bus === 'ide' ? 'abcd' : 'abcdefghijklmnopqrstuvwxyz';
  const letter = [...letters].find((each) => !taken.has(`${prefix}${each}`));
  if (!letter) {
    throw new LibvirtAdapterError(
      'InvalidState',
      'The machine has no room for another drive.',
    );
  }
  const drive = document.createElement('disk', {
    type: 'volume',
    device: 'cdrom',
  });
  for (const child of [
    document.createElement('driver', { name: 'qemu', type: 'raw' }),
    mediaSource(document, media),
    document.createElement('target', { dev: `${prefix}${letter}`, bus }),
    document.createElement('readonly'),
  ])
    drive.appendChild(child);
  return serializeElement(drive);
};
