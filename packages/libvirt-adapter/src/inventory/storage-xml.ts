import type { StoragePoolType } from '../contracts/libvirt-storage';
import { attribute, firstChild, parseXml, textOf } from '../xml/xml-document';
import { bytesOf } from '../xml/xml-quantities';

export interface PoolXmlFacts {
  type: StoragePoolType;
  path: string | null;
}

const POOL_TYPES: readonly StoragePoolType[] = [
  'dir',
  'fs',
  'netfs',
  'logical',
  'disk',
  'iscsi',
  'iscsi-direct',
  'scsi',
  'mpath',
  'rbd',
  'gluster',
  'zfs',
  'vstorage',
];

export const readPoolXml = (xml: string): PoolXmlFacts => {
  const root = parseXml(xml, 'pool').root;
  const type = attribute(root, 'type');
  const target = firstChild(root, 'target');
  return {
    type: POOL_TYPES.find((known) => known === type) ?? 'other',
    path: target ? textOf(firstChild(target, 'path')) : null,
  };
};

export interface VolumeXmlFacts {
  format: string | null;
  capacityBytes: number | null;
  allocationBytes: number | null;
}

export const readVolumeXml = (xml: string): VolumeXmlFacts => {
  const root = parseXml(xml, 'volume').root;
  const target = firstChild(root, 'target');
  const format = target ? firstChild(target, 'format') : null;
  return {
    format: format ? attribute(format, 'type') : null,
    capacityBytes: bytesOf(firstChild(root, 'capacity'), 'bytes'),
    allocationBytes: bytesOf(firstChild(root, 'allocation'), 'bytes'),
  };
};
