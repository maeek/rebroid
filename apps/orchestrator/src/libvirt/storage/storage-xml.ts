import type { Element } from '@xmldom/xmldom';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { DiskDevice, DiskSource } from '../contracts/libvirt-machine';
import {
  CHECKPOINT_NAME_PATTERN,
  DISK_TARGET_PATTERN,
  type BackingImage,
  type BackupRequest,
  type CheckpointRequest,
  type MachineBackup,
  type MachineCheckpoint,
} from '../contracts/libvirt-machine-storage';
import { isStoragePoolTargetPath } from '../contracts/libvirt-storage-pool-lifecycle.port';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from '../xml/xml-document';

const DISK_DEVICES: readonly string[] = ['disk', 'cdrom', 'floppy', 'lun'];

/** A disk of the domain XML, before the host's figures are added. */
export interface DomainDisk {
  target: string;
  device: DiskDevice;
  bus: string | null;
  source: DiskSource | null;
  format: string | null;
  readonly: boolean;
  backingChain: BackingImage[];
}

/**
 * A disk or backing image's source, summarized as the machine detail does:
 * paths for files, block devices and directories, pool and volume names, and
 * only the protocol and name of a network disk.
 */
const sourceOf = (element: Element): DiskSource | null => {
  const source = firstChild(element, 'source');
  if (!source) return null;
  const type = attribute(element, 'type');
  const value = (name: string) => attribute(source, name);
  const file = value('file');
  const dev = value('dev');
  const dir = value('dir');
  const pool = value('pool');
  const volume = value('volume');
  const protocol = value('protocol');
  if (type === 'file' && file) return { kind: 'file', path: file };
  if (type === 'block' && dev) return { kind: 'block', path: dev };
  if (type === 'dir' && dir) return { kind: 'directory', path: dir };
  if (type === 'volume' && pool && volume) {
    return { kind: 'volume', pool, volume };
  }
  if (type === 'network' && protocol) {
    return { kind: 'network', protocol, name: value('name') };
  }
  return { kind: 'other' };
};

const indexOf = (element: Element): number | null => {
  const index = Number(attribute(element, 'index'));
  return Number.isSafeInteger(index) && index > 0 ? index : null;
};

/** The nested `<backingStore>` elements, nearest first; an empty one ends the chain. */
const backingChainOf = (disk: Element): BackingImage[] => {
  const chain: BackingImage[] = [];
  let store = firstChild(disk, 'backingStore');
  // A chain deeper than this is not one libvirt wrote.
  while (store && chain.length < 64) {
    const source = sourceOf(store);
    if (!source) break;
    const format = firstChild(store, 'format');
    chain.push({
      index: indexOf(store),
      source,
      format: format ? attribute(format, 'type') : null,
    });
    store = firstChild(store, 'backingStore');
  }
  return chain;
};

/**
 * The disks of a `<domain>` XML in definition order, with their backing
 * chains. Disks without a target are left out: nothing can address them.
 */
export const domainDisksOf = (xml: string): DomainDisk[] => {
  const devices = firstChild(parseXml(xml, 'domain').root, 'devices');
  if (!devices) return [];
  const disks: DomainDisk[] = [];
  for (const disk of childElements(devices, 'disk')) {
    const targetElement = firstChild(disk, 'target');
    const target = targetElement ? attribute(targetElement, 'dev') : null;
    if (!target) continue;
    const device = attribute(disk, 'device') ?? 'disk';
    const driver = firstChild(disk, 'driver');
    disks.push({
      target,
      device: (DISK_DEVICES.includes(device) ? device : 'disk') as DiskDevice,
      bus: targetElement ? attribute(targetElement, 'bus') : null,
      source: sourceOf(disk),
      format: driver ? attribute(driver, 'type') : null,
      readonly: firstChild(disk, 'readonly') !== null,
      backingChain: backingChainOf(disk),
    });
  }
  return disks;
};

/** `Unsupported` unless `target` looks like a guest disk target. */
export const assertDiskTarget = (target: string): void => {
  if (!DISK_TARGET_PATTERN.test(target)) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The disk target is not valid.',
    );
  }
};

/** A reference to an existing checkpoint: any text libvirt could have named it, without control characters. */
export const assertCheckpointReference = (name: string): void => {
  const valid =
    name.length > 0 &&
    name.length <= 255 &&
    ![...name].some((char) => {
      const code = char.charCodeAt(0);
      return code < 0x20 || code === 0x7f;
    });
  if (!valid) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The checkpoint name is not valid.',
    );
  }
};

const assertNewCheckpointName = (name: string): void => {
  if (!CHECKPOINT_NAME_PATTERN.test(name)) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The checkpoint name is not valid.',
    );
  }
};

/** An absolute host path for a file libvirt writes: `Unsupported` otherwise. */
export const assertHostPath = (path: string): void => {
  if (!isStoragePoolTargetPath(path) || path === '/') {
    throw new LibvirtAdapterError('Unsupported', 'The path is not valid.');
  }
};

/** Disk selections with valid, distinct targets. */
const assertDiskSelection = (
  disks: readonly { target: string; include: boolean }[],
): void => {
  const seen = new Set<string>();
  for (const { target } of disks) {
    assertDiskTarget(target);
    if (seen.has(target)) {
      throw new LibvirtAdapterError('Unsupported', 'A disk is listed twice.');
    }
    seen.add(target);
  }
};

/** The `<disk>` a block copy writes to. Every value goes through the serializer. */
export const blockCopyDestinationXml = (destination: {
  path: string;
  format: string;
}): string => {
  assertHostPath(destination.path);
  if (destination.format !== 'qcow2' && destination.format !== 'raw') {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The image format is not supported.',
    );
  }
  const document = parseXml('<disk/>');
  document.root.setAttribute('type', 'file');
  document.root.appendChild(
    document.createElement('source', { file: destination.path }),
  );
  document.root.appendChild(
    document.createElement('driver', { type: destination.format }),
  );
  return document.serialize();
};

/** A checkpoint as libvirt's `<domaincheckpoint>` XML describes it. A domain it embeds is ignored. */
export const checkpointOf = (xml: string): MachineCheckpoint => {
  const root = parseXml(xml, 'domaincheckpoint').root;
  const seconds = Number(textOf(firstChild(root, 'creationTime')));
  const parent = firstChild(root, 'parent');
  const disksElement = firstChild(root, 'disks');
  return {
    name: textOf(firstChild(root, 'name')) ?? '',
    description: textOf(firstChild(root, 'description')),
    createdAtMs:
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
    parent: parent ? textOf(firstChild(parent, 'name')) : null,
    disks: (disksElement ? childElements(disksElement, 'disk') : [])
      .filter((disk) => attribute(disk, 'checkpoint') !== 'no')
      .map((disk) => ({
        target: attribute(disk, 'name') ?? '',
        bitmap: attribute(disk, 'bitmap'),
      }))
      .filter((disk) => disk.target !== ''),
  };
};

/** The `<domaincheckpoint>` XML that asks for a checkpoint. Text is escaped by the serializer. */
export const checkpointRequestXml = (
  request: Pick<CheckpointRequest, 'name' | 'description' | 'disks'>,
): string => {
  assertNewCheckpointName(request.name);
  const document = parseXml('<domaincheckpoint/>');
  const root = document.root;
  root.appendChild(document.createTextElement('name', request.name));
  if (request.description) {
    root.appendChild(
      document.createTextElement('description', request.description),
    );
  }
  if (request.disks && request.disks.length > 0) {
    assertDiskSelection(request.disks);
    const disks = document.createElement('disks');
    for (const { target, include } of request.disks) {
      disks.appendChild(
        document.createElement('disk', {
          name: target,
          checkpoint: include ? 'bitmap' : 'no',
        }),
      );
    }
    root.appendChild(disks);
  }
  return document.serialize();
};

/** Newest first, then by name, so a list reads the same way every time. */
export const byCheckpointAge = (a: MachineCheckpoint, b: MachineCheckpoint) =>
  (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0) || a.name.localeCompare(b.name);

/** The directory without trailing slashes, so file names join with one. */
const directoryOf = (path: string): string => {
  assertHostPath(path);
  return path.replace(/\/+$/, '');
};

/**
 * The `<domainbackup mode='push'>` XML of a backup request, and the
 * `<domaincheckpoint>` XML to create with it (null without
 * `checkpointName`). Each included disk is written to
 * `<destinationDir>/<target>.qcow2`: the file name comes only from the
 * validated target.
 */
export const backupRequestXml = (
  request: BackupRequest,
): { backupXml: string; checkpointXml: string | null } => {
  if (request.format !== 'qcow2') {
    throw new LibvirtAdapterError(
      'Unsupported',
      'The backup format is not supported.',
    );
  }
  assertDiskSelection(request.disks);
  if (!request.disks.some((disk) => disk.include)) {
    throw new LibvirtAdapterError(
      'Unsupported',
      'A backup needs at least one disk.',
    );
  }
  const directory = directoryOf(request.destinationDir);
  const document = parseXml('<domainbackup/>');
  const root = document.root;
  root.setAttribute('mode', 'push');
  if (request.incrementalFrom !== undefined) {
    assertCheckpointReference(request.incrementalFrom);
    root.appendChild(
      document.createTextElement('incremental', request.incrementalFrom),
    );
  }
  const disks = document.createElement('disks');
  for (const { target, include } of request.disks) {
    if (!include) {
      disks.appendChild(
        document.createElement('disk', { name: target, backup: 'no' }),
      );
      continue;
    }
    const disk = document.createElement('disk', {
      name: target,
      backup: 'yes',
      type: 'file',
    });
    disk.appendChild(
      document.createElement('target', {
        file: `${directory}/${target}.${request.format}`,
      }),
    );
    disk.appendChild(
      document.createElement('driver', { type: request.format }),
    );
    disks.appendChild(disk);
  }
  root.appendChild(disks);
  const checkpointXml =
    request.checkpointName === undefined
      ? null
      : checkpointRequestXml({
          name: request.checkpointName,
          disks: request.disks,
        });
  return { backupXml: document.serialize(), checkpointXml };
};

const backupModeOf = (value: string | null): MachineBackup['mode'] => {
  if (value === 'pull') return 'pull';
  // libvirt's default mode is push.
  if (value === 'push' || value === null) return 'push';
  return 'unknown';
};

/**
 * A running backup as `virDomainBackupGetXMLDesc` describes it. A pull
 * backup's NBD server and scratch files are left out; a push backup's target
 * file is the one the request named.
 */
export const backupOf = (xml: string): MachineBackup => {
  const root = parseXml(xml, 'domainbackup').root;
  const mode = backupModeOf(attribute(root, 'mode'));
  const disksElement = firstChild(root, 'disks');
  return {
    mode,
    incremental: textOf(firstChild(root, 'incremental')),
    disks: (disksElement ? childElements(disksElement, 'disk') : [])
      .map((disk) => {
        const target = firstChild(disk, 'target');
        const driver = firstChild(disk, 'driver');
        return {
          target: attribute(disk, 'name') ?? '',
          included: attribute(disk, 'backup') !== 'no',
          destination:
            mode === 'push' && target ? attribute(target, 'file') : null,
          format: driver ? attribute(driver, 'type') : null,
        };
      })
      .filter((disk) => disk.target !== ''),
  };
};
