import type { Element } from '@xmldom/xmldom';
import type { DefinitionDifference } from '../contracts/libvirt-machine-definition';
import {
  fieldDevicesOf,
  resourcesOf,
  withDeviceFields,
} from '../xml/machine-definition-xml';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  type XmlDocument,
} from '../xml/xml-document';

const TEXT_NODE = 3;

/**
 * Parts of a domain that say nothing about what the machine may reach or use:
 * its names, and what libvirt or the guest's clock fills in. Devices and the
 * processor and memory amounts are compared on their own.
 */
const ignoredParts = new Set([
  'name',
  'uuid',
  'title',
  'description',
  'metadata',
  'genid',
  'resource',
  'currentMemory',
  'vcpus',
  'devices',
]);

/** An element as text that two equal configurations share. Everything counts except the order of attributes. */
const exact = (element: Element, skip: readonly string[] = []): string => {
  const attributes = Array.from(element.attributes)
    .map(({ name, value }) => `${name}=${JSON.stringify(value)}`)
    .sort();
  const text = Array.from(element.childNodes)
    .filter((node) => node.nodeType === TEXT_NODE)
    .map((node) => node.nodeValue?.trim() ?? '')
    .join('');
  const children = childElements(element)
    .filter((child) => !skip.includes(child.tagName))
    .map((child) => exact(child));
  return `<${element.tagName} ${attributes.join(' ')}>${JSON.stringify(text)}${children.join('')}</>`;
};

const without = (element: Element, ...attributes: string[]) => {
  const copy = element.cloneNode(true) as Element;
  for (const name of attributes) copy.removeAttribute(name);
  return copy;
};

/** An amount's element without the amount, which leaves settings such as `cpuset` and `dumpCore`. */
const withoutAmount = (element: Element, ...attributes: string[]) => {
  const copy = without(element, ...attributes);
  copy.textContent = '';
  return copy;
};

/** The label every host gives a machine by default, which only a machine that has run may show. */
const isDefaultLabel = (label: Element) =>
  attribute(label, 'type') === 'dynamic' &&
  attribute(label, 'relabel') !== 'no' &&
  firstChild(label, 'baselabel') === null;

/** One element of a domain as it is compared, or null for one that is not. */
const comparedPart = (part: Element): Element | null => {
  if (ignoredParts.has(part.tagName)) return null;
  switch (part.tagName) {
    case 'vcpu':
      return withoutAmount(part, 'current');
    case 'memory':
      return withoutAmount(part, 'unit');
    case 'clock':
      return without(part, 'adjustment');
    case 'seclabel':
      return isDefaultLabel(part) ? null : part;
    case 'cpu': {
      // The cores follow the number of processors.
      const copy = without(part);
      firstChild(copy, 'topology')?.removeAttribute('cores');
      return copy;
    }
    default:
      return part;
  }
};

/**
 * The audio output that plays nothing and the q35 chipset's own watchdog.
 * QEMU's driver adds both to a definition and leaves them out of migratable XML.
 */
export const isAddedByHypervisor = (device: Element) =>
  (device.tagName === 'audio' && attribute(device, 'type') === 'none') ||
  (device.tagName === 'watchdog' &&
    attribute(device, 'model') === 'itco' &&
    attribute(device, 'action') === 'reset');

/**
 * Whether a device is compared as a whole. Libvirt adds controllers for the
 * devices that need them, and a plain input device reaches nothing on the host.
 */
const isWholeDevice = (device: Element) => {
  if (device.tagName === 'input') return firstChild(device, 'source') !== null;
  if (isAddedByHypervisor(device)) return false;
  return !['disk', 'interface', 'graphics', 'controller'].includes(
    device.tagName,
  );
};

/** What two domains are compared by, except their amounts and the devices that have fields. */
const partsOf = (domain: Element): Map<string, string[]> => {
  const parts = new Map<string, string[]>();
  const add = (name: string, text: string) =>
    parts.set(name, [...(parts.get(name) ?? []), text].sort());
  for (const { name, value } of Array.from(domain.attributes)) {
    if (name !== 'id') add('domain', `${name}=${value}`);
  }
  for (const child of childElements(domain)) {
    const part = comparedPart(child);
    if (part) add(child.tagName, exact(part));
  }
  const devices = firstChild(domain, 'devices');
  for (const device of devices ? childElements(devices) : []) {
    if (isWholeDevice(device)) add(device.tagName, exact(device, ['address']));
  }
  return parts;
};

const deviceChanges = (
  document: XmlDocument,
  stored: Element,
  snapshot: Element,
): DefinitionDifference[] => {
  const before = new Map(fieldDevicesOf(stored).map((d) => [d.id, d]));
  const after = new Map(fieldDevicesOf(snapshot).map((d) => [d.id, d]));
  const changes: DefinitionDifference[] = [];
  const change = (
    { id, kind }: { id: string; kind: 'disk' | 'interface' | 'graphics' },
    what: 'added' | 'removed' | 'changed',
    fields: string[] = [],
    beyondFields = false,
  ) =>
    changes.push({
      scope: 'device',
      id,
      kind,
      change: what,
      fields,
      beyondFields,
    });

  for (const [id, device] of after) {
    const current = before.get(id);
    if (!current) {
      change(device, 'added');
      continue;
    }
    const fields = Object.keys(device.fields).filter(
      (name) => device.fields[name] !== current.fields[name],
    );
    const expected = withDeviceFields(document, current, device.fields);
    const beyondFields =
      exact(expected, ['address']) !== exact(device.element, ['address']);
    if (fields.length > 0 || beyondFields) {
      change(device, 'changed', fields, beyondFields);
    }
  }
  for (const [id, device] of before) {
    if (!after.has(id)) change(device, 'removed');
  }
  return changes;
};

/** What the stored definition gets when `kept` replaces it. */
const differencesOf = (
  document: XmlDocument,
  kept: Element,
): DefinitionDifference[] => {
  const stored = document.root;
  const names = new Set<string>();
  const amounts = resourcesOf(kept);
  const currentAmounts = resourcesOf(stored);
  if (amounts.vcpus !== currentAmounts.vcpus) names.add('vcpus');
  if (amounts.memoryMiB !== currentAmounts.memoryMiB) names.add('memoryMiB');
  const parts = partsOf(kept);
  const currentParts = partsOf(stored);
  for (const name of new Set([...parts.keys(), ...currentParts.keys()])) {
    if (parts.get(name)?.join() !== currentParts.get(name)?.join()) {
      names.add(name);
    }
  }
  return [
    ...[...names].map((name) => ({ scope: 'setting' as const, name })),
    ...deviceChanges(document, stored, kept),
  ];
};

/**
 * What a revert to the snapshot would change in the stored definition. The
 * snapshot's `<domain>` is what the machine ran with, or its definition while
 * it was off; `<inactiveDomain>` is the definition that waited for the next
 * start. A revert brings back both, so both are compared.
 */
export const snapshotDifferences = (
  snapshotXml: string,
  storedXml: string,
): DefinitionDifference[] => {
  const { root } = parseXml(snapshotXml, 'domainsnapshot');
  const document = parseXml(storedXml, 'domain');
  const domain = firstChild(root, 'domain');
  // Nothing says what the revert would bring back.
  if (!domain) return [{ scope: 'setting', name: 'domain' }];
  return [domain, ...childElements(root, 'inactiveDomain')].flatMap((kept) =>
    differencesOf(document, kept),
  );
};

/**
 * What storing the configuration a machine runs with, read as migratable XML,
 * would change in the stored definition.
 */
export const runningDifferences = (
  runningXml: string,
  storedXml: string,
): DefinitionDifference[] =>
  differencesOf(
    parseXml(storedXml, 'domain'),
    parseXml(runningXml, 'domain').root,
  );
