import type {
  MachineSnapshot,
  SnapshotLocation,
  SnapshotRequest,
} from '../contracts/libvirt-machine-snapshots';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from '../xml/xml-document';

const locationOf = (value: string | null): SnapshotLocation => {
  if (value === 'internal' || value === 'external') return value;
  return 'none';
};

/**
 * A snapshot as libvirt's `<domainsnapshot>` XML describes it. The domain
 * definition the XML carries is ignored, and so are disk source paths: only
 * the disk targets reach the result.
 */
export const snapshotOf = (xml: string, current: boolean): MachineSnapshot => {
  const root = parseXml(xml, 'domainsnapshot').root;
  const seconds = Number(textOf(firstChild(root, 'creationTime')));
  const parent = firstChild(root, 'parent');
  const disksElement = firstChild(root, 'disks');
  const memory = firstChild(root, 'memory');
  return {
    name: textOf(firstChild(root, 'name')) ?? '',
    description: textOf(firstChild(root, 'description')),
    createdAtMs:
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
    state: textOf(firstChild(root, 'state')) ?? 'unknown',
    parent: parent ? textOf(firstChild(parent, 'name')) : null,
    current,
    memory: locationOf(memory ? attribute(memory, 'snapshot') : null),
    disks: (disksElement ? childElements(disksElement, 'disk') : [])
      .map((disk) => ({
        target: attribute(disk, 'name') ?? '',
        location: locationOf(attribute(disk, 'snapshot')),
      }))
      .filter((disk) => disk.target !== '' && disk.location !== 'none'),
  };
};

/** The `<domainsnapshot>` XML that asks for a snapshot with libvirt's defaults. Text is escaped by the serializer. */
export const snapshotRequestXml = (request: SnapshotRequest): string => {
  const document = parseXml('<domainsnapshot/>');
  document.root.appendChild(document.createTextElement('name', request.name));
  if (request.description) {
    document.root.appendChild(
      document.createTextElement('description', request.description),
    );
  }
  return document.serialize();
};

/** Newest first, then by name, so a list reads the same way every time. */
export const bySnapshotAge = (a: MachineSnapshot, b: MachineSnapshot) =>
  (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0) || a.name.localeCompare(b.name);
