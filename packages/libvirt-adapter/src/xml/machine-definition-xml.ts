import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import type { Element } from '@xmldom/xmldom';
import {
  definitionDeviceKinds,
  diskLimitFields,
  supportsDeviceFields,
  type DiskLimitField,
  type FieldDeviceKind,
  type DefinitionDevice,
  type DefinitionDeviceKind,
  type DefinitionDeviceOperation,
  type DefinitionError,
  type DefinitionErrorCode,
  type DefinitionFields,
  type DefinitionFieldValue,
  type MachineDefinitionChange,
} from '../contracts/libvirt-machine-definition';
import { bytesOf, integerOf } from './xml-quantities';
import {
  XmlParseError,
  attribute,
  childElements,
  firstChild,
  insertElementAfter,
  parseXml,
  removeAttribute,
  removeElement,
  serializeElement,
  textOf,
  type XmlDocument,
} from './xml-document';

const MAX_OPERATIONS = 64;
const MAX_FRAGMENT_LENGTH = 16 * 1024;
const MIB = 1024 * 1024;
const MAX_VCPUS = 512;
const MIN_MEMORY_MIB = 16;
const MAX_MEMORY_MIB = 4 * 1024 * 1024;

/** What a field accepts. `keep` is a value the definition may hold that cannot be set, only left as it is. */
type Rule =
  | { type: 'enum'; values: readonly string[]; nullable: boolean }
  | {
      type: 'text';
      pattern: RegExp;
      max: number;
      nullable: boolean;
      check?: (value: string) => boolean;
    }
  | { type: 'boolean' }
  | { type: 'port' }
  | { type: 'limit' };

type Schema = Readonly<Record<string, Rule>>;

const NO_CONTROL = '[^\\u0000-\\u001f\\u007f]';
const pathText: Rule = {
  type: 'text',
  pattern: new RegExp(`^/${NO_CONTROL}*$`),
  max: 4096,
  nullable: true,
};
const nameText: Rule = {
  type: 'text',
  pattern: /^[A-Za-z0-9][A-Za-z0-9_.:+ -]*$/,
  max: 255,
  nullable: true,
};

/**
 * A disk's I/O limits: the `<iotune>` element's fields, each a positive count
 * per second or null for no limit. A total limit and a directional one of the
 * same measure cannot both be set.
 */
const diskLimits: Readonly<Record<DiskLimitField, string>> = {
  totalBytesSec: 'total_bytes_sec',
  readBytesSec: 'read_bytes_sec',
  writeBytesSec: 'write_bytes_sec',
  totalIopsSec: 'total_iops_sec',
  readIopsSec: 'read_iops_sec',
  writeIopsSec: 'write_iops_sec',
};

/** Total and directional limits of one measure, which libvirt refuses together. */
const limitGroups: readonly [DiskLimitField, DiskLimitField, DiskLimitField][] =
  [
    ['totalBytesSec', 'readBytesSec', 'writeBytesSec'],
    ['totalIopsSec', 'readIopsSec', 'writeIopsSec'],
  ];

const limitRule: Rule = { type: 'limit' };

const schemas: Readonly<Record<FieldDeviceKind, Schema>> = {
  disk: {
    device: { type: 'enum', values: ['disk', 'cdrom'], nullable: false },
    target: {
      type: 'text',
      pattern: /^(vd|sd|hd|xvd)[a-z]{1,3}$/,
      max: 8,
      nullable: false,
    },
    bus: {
      type: 'enum',
      values: ['virtio', 'sata', 'scsi', 'ide', 'usb'],
      nullable: true,
    },
    format: { type: 'enum', values: ['qcow2', 'raw'], nullable: true },
    sourceType: {
      type: 'enum',
      values: ['file', 'volume', 'none'],
      nullable: false,
    },
    file: pathText,
    pool: nameText,
    volume: nameText,
    readOnly: { type: 'boolean' },
    ...Object.fromEntries(diskLimitFields.map((field) => [field, limitRule])),
  },
  interface: {
    mac: {
      type: 'text',
      pattern: /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i,
      max: 17,
      nullable: false,
      // The multicast bit makes an address that no interface can have.
      check: (value) => (Number.parseInt(value.slice(0, 2), 16) & 1) === 0,
    },
    sourceType: {
      type: 'enum',
      values: ['network', 'bridge'],
      nullable: false,
    },
    network: nameText,
    bridge: nameText,
    model: {
      type: 'enum',
      values: ['virtio', 'e1000e', 'e1000', 'rtl8139'],
      nullable: true,
    },
  },
  graphics: {
    type: { type: 'enum', values: ['vnc', 'spice'], nullable: false },
    listen: {
      type: 'enum',
      values: ['address', 'socket', 'none'],
      nullable: false,
    },
    address: {
      type: 'text',
      pattern: /^[0-9a-fA-F.:]+$/,
      max: 45,
      nullable: true,
      check: (value) => isIP(value) !== 0,
    },
    port: { type: 'port' },
  },
};

/** The field that names a device; it is set when the device is added and never changed. */
const identityField: Readonly<Record<FieldDeviceKind, string | null>> = {
  disk: 'target',
  interface: 'mac',
  graphics: null,
};

const defaults: Readonly<Record<FieldDeviceKind, () => DefinitionFields>> = {
  disk: () => ({
    device: 'disk',
    target: null,
    bus: 'virtio',
    format: 'qcow2',
    sourceType: 'file',
    file: null,
    pool: null,
    volume: null,
    readOnly: false,
    ...Object.fromEntries(diskLimitFields.map((field) => [field, null])),
  }),
  interface: () => ({
    mac: null,
    sourceType: 'network',
    network: 'default',
    bridge: null,
    model: 'virtio',
  }),
  graphics: () => ({
    type: 'vnc',
    listen: 'address',
    address: '127.0.0.1',
    port: null,
  }),
};

interface FieldProblem {
  field: string;
  code: DefinitionErrorCode;
}

const nullProblem = (rule: Rule): DefinitionErrorCode | null => {
  if (rule.type === 'port' || rule.type === 'limit') return null;
  if (rule.type === 'boolean') return 'invalid';
  return rule.nullable ? null : 'required';
};

/** Checks one value against its rule; null when it is fine. */
const problemOf = (
  rule: Rule,
  value: unknown,
  current: DefinitionFieldValue | undefined,
): DefinitionErrorCode | null => {
  // A value the definition already holds can stay, even when it cannot be set.
  if (value === current) return null;
  if (value === null) return nullProblem(rule);
  switch (rule.type) {
    case 'boolean':
      return typeof value === 'boolean' ? null : 'invalid';
    case 'port':
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 1024 &&
        value <= 65535
        ? null
        : 'invalid';
    case 'limit':
      return typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0
        ? null
        : 'invalid';
    case 'enum':
      return typeof value === 'string' && rule.values.includes(value)
        ? null
        : 'invalid';
    case 'text':
      return typeof value === 'string' &&
        value.length > 0 &&
        value.length <= rule.max &&
        rule.pattern.test(value) &&
        (rule.check?.(value) ?? true)
        ? null
        : 'invalid';
  }
};

/** Applies the given fields over `base`; unknown fields and bad values are problems. */
const mergeFields = (
  kind: FieldDeviceKind,
  raw: Record<string, unknown>,
  base: DefinitionFields,
): { fields: DefinitionFields; problems: FieldProblem[] } => {
  const schema = schemas[kind];
  const fields: DefinitionFields = { ...base };
  const problems: FieldProblem[] = [];
  for (const [name, value] of Object.entries(raw)) {
    const rule = Object.hasOwn(schema, name) ? schema[name] : undefined;
    if (!rule) {
      problems.push({ field: name, code: 'unsupported' });
      continue;
    }
    const code = problemOf(rule, value, base[name]);
    if (code) {
      problems.push({ field: name, code });
      continue;
    }
    fields[name] = (
      typeof value === 'string' && name === 'mac' ? value.toLowerCase() : value
    ) as DefinitionFieldValue;
  }
  return { fields, problems };
};

const requiredWhen = (
  fields: DefinitionFields,
  names: string[],
): FieldProblem[] =>
  names
    .filter((name) => fields[name] === null || fields[name] === undefined)
    .map((field) => ({ field, code: 'required' as const }));

/** Fields that depend on each other, and the ones the chosen source leaves unused. */
const settle = (
  kind: DefinitionDeviceKind,
  fields: DefinitionFields,
): { fields: DefinitionFields; problems: FieldProblem[] } => {
  const settled = { ...fields };
  if (kind === 'disk') {
    const problems = requiredWhen(fields, ['target']);
    for (const [total, ...directions] of limitGroups) {
      if (
        fields[total] !== null &&
        fields[total] !== undefined &&
        directions.some(
          (field) => fields[field] !== null && fields[field] !== undefined,
        )
      ) {
        problems.push({ field: total, code: 'invalid' });
      }
    }
    if (fields.sourceType === 'file') {
      problems.push(...requiredWhen(fields, ['file']));
      settled.pool = null;
      settled.volume = null;
    } else if (fields.sourceType === 'volume') {
      problems.push(...requiredWhen(fields, ['pool', 'volume']));
      settled.file = null;
    } else if (fields.sourceType === 'none') {
      if (fields.device === 'disk') {
        problems.push({ field: 'sourceType', code: 'invalid' });
      }
      settled.file = null;
      settled.pool = null;
      settled.volume = null;
    }
    return { fields: settled, problems };
  }
  if (kind === 'interface') {
    const problems: FieldProblem[] = [];
    if (fields.sourceType === 'network') {
      problems.push(...requiredWhen(fields, ['network']));
      settled.bridge = null;
    } else if (fields.sourceType === 'bridge') {
      problems.push(...requiredWhen(fields, ['bridge']));
      settled.network = null;
    }
    return { fields: settled, problems };
  }
  const problems: FieldProblem[] = [];
  if (fields.listen !== 'address') {
    settled.address = null;
    if (fields.listen === 'socket' || fields.listen === 'none') {
      settled.port = null;
    }
  }
  return { fields: settled, problems };
};

// ---- reading devices ----

const textAttribute = (element: Element | null, name: string) =>
  element ? attribute(element, name) : null;

const diskFields = (disk: Element): DefinitionFields => {
  const device = attribute(disk, 'device') ?? 'disk';
  const type = attribute(disk, 'type');
  const source = firstChild(disk, 'source');
  const driver = firstChild(disk, 'driver');
  const target = firstChild(disk, 'target');
  let sourceType = 'other';
  if (!source && (device === 'cdrom' || device === 'disk')) {
    sourceType = 'none';
  } else if (type === 'file' && attribute(source as Element, 'file')) {
    sourceType = 'file';
  } else if (
    type === 'volume' &&
    attribute(source as Element, 'pool') &&
    attribute(source as Element, 'volume')
  ) {
    sourceType = 'volume';
  }
  return {
    device: device === 'disk' || device === 'cdrom' ? device : 'other',
    target: textAttribute(target, 'dev'),
    bus: textAttribute(target, 'bus'),
    format: textAttribute(driver, 'type'),
    sourceType,
    file: sourceType === 'file' ? textAttribute(source, 'file') : null,
    pool: sourceType === 'volume' ? textAttribute(source, 'pool') : null,
    volume: sourceType === 'volume' ? textAttribute(source, 'volume') : null,
    readOnly: firstChild(disk, 'readonly') !== null,
    ...diskLimitValues(firstChild(disk, 'iotune')),
  };
};

const diskLimitValues = (iotune: Element | null): DefinitionFields =>
  Object.fromEntries(
    diskLimitFields.map((field) => {
      const value = iotune
        ? integerOf(textOf(firstChild(iotune, diskLimits[field])))
        : null;
      return [field, value !== null && value > 0 ? value : null];
    }),
  );

const interfaceFields = (nic: Element): DefinitionFields => {
  const type = attribute(nic, 'type');
  const source = firstChild(nic, 'source');
  const mac = textAttribute(firstChild(nic, 'mac'), 'address');
  const network = textAttribute(source, 'network');
  const bridge = textAttribute(source, 'bridge');
  let sourceType = 'other';
  if (type === 'network' && network) sourceType = 'network';
  else if (type === 'bridge' && bridge) sourceType = 'bridge';
  return {
    mac: mac?.toLowerCase() ?? null,
    sourceType,
    network: sourceType === 'network' ? network : null,
    bridge: sourceType === 'bridge' ? bridge : null,
    model: textAttribute(firstChild(nic, 'model'), 'type'),
  };
};

const graphicsFields = (graphics: Element): DefinitionFields => {
  const listenElement = firstChild(graphics, 'listen');
  const listenType = textAttribute(listenElement, 'type');
  let listen = 'other';
  let address: string | null = null;
  if (
    listenType === 'address' ||
    (!listenElement && attribute(graphics, 'listen'))
  ) {
    listen = 'address';
    address =
      textAttribute(listenElement, 'address') ?? attribute(graphics, 'listen');
  } else if (listenType === 'socket') {
    listen = 'socket';
  } else if (listenType === 'none') {
    listen = 'none';
  }
  const port = integerOf(attribute(graphics, 'port'));
  const auto = attribute(graphics, 'autoport') === 'yes';
  return {
    type: attribute(graphics, 'type') ?? 'other',
    listen,
    address,
    port: listen === 'address' && !auto && port && port > 0 ? port : null,
  };
};

const readers: Readonly<
  Record<FieldDeviceKind, (element: Element) => DefinitionFields>
> = { disk: diskFields, interface: interfaceFields, graphics: graphicsFields };

const diskSourceText = (fields: DefinitionFields): string => {
  if (fields.sourceType === 'file') return String(fields.file);
  if (fields.sourceType === 'volume') {
    return `${String(fields.pool)}/${String(fields.volume)}`;
  }
  return fields.sourceType === 'none' ? 'no media' : 'other source';
};

const interfaceAttachmentText = (fields: DefinitionFields): string => {
  if (fields.sourceType === 'network') {
    return `network ${String(fields.network)}`;
  }
  if (fields.sourceType === 'bridge') return `bridge ${String(fields.bridge)}`;
  return 'other attachment';
};

const graphicsWhereText = (fields: DefinitionFields): string => {
  if (fields.listen !== 'address') return String(fields.listen);
  const port = fields.port === null ? '' : `:${String(fields.port)}`;
  return `${String(fields.address)}${port}`;
};

const summaryOf = (
  kind: DefinitionDeviceKind,
  fields: DefinitionFields,
): string => {
  if (kind === 'disk') {
    const bus = String(fields.bus ?? 'default bus');
    return `${String(fields.target)} (${String(fields.device)}, ${bus}): ${diskSourceText(fields)}`;
  }
  if (kind === 'interface') {
    return `${String(fields.mac)} on ${interfaceAttachmentText(fields)}`;
  }
  if (!supportsDeviceFields(kind))
    return [kind, fields.type, fields.model].filter(Boolean).join(' ');
  return `${String(fields.type).toUpperCase()} on ${graphicsWhereText(fields)}`;
};

interface Entry {
  id: string;
  kind: DefinitionDeviceKind;
  element: Element;
  fields: DefinitionFields;
}

const idOf = (
  kind: DefinitionDeviceKind,
  fields: DefinitionFields,
  index: number,
): string => {
  if (kind === 'disk' && fields.target) return `disk:${String(fields.target)}`;
  if (kind === 'interface' && fields.mac) {
    return `interface:${String(fields.mac)}`;
  }
  return `${kind}:${index}`;
};

const listEntries = (devices: Element | null): Entry[] => {
  if (!devices) return [];
  const entries: Entry[] = [];
  const used = new Set<string>();
  for (const kind of definitionDeviceKinds) {
    childElements(devices, kind).forEach((element, index) => {
      const fields = supportsDeviceFields(kind)
        ? readers[kind](element)
        : {
            type: attribute(element, 'type'),
            model: attribute(element, 'model'),
          };
      let id = idOf(kind, fields, index);
      while (used.has(id)) id = `${id}#`;
      used.add(id);
      entries.push({ id, kind, element, fields });
    });
  }
  return entries;
};

/** The disks, interfaces and displays of a domain, with the fields the editor shows. */
export const fieldDevicesOf = (root: Element) =>
  listEntries(firstChild(root, 'devices')).flatMap(({ kind, ...entry }) =>
    supportsDeviceFields(kind) ? [{ ...entry, kind }] : [],
  );

// SECURE domain XML includes graphics passwords and HTTP cookies on network disks.
// Never send them to the editor. Replacing a cookie-bearing fragment would either
// discard credentials or forward them to a different source.
const hasCookies = (element: Element) =>
  element.getElementsByTagName('cookies').length > 0;
const fragmentOf = (element: Element): string => {
  if (!element.hasAttribute('passwd') && !hasCookies(element))
    return serializeElement(element);
  const copy = element.cloneNode(true) as Element;
  removeAttribute(copy, 'passwd');
  for (const cookies of Array.from(copy.getElementsByTagName('cookies')))
    removeElement(cookies);
  return serializeElement(copy);
};

/** The definition's hash: it changes with anything the XML says. */
export const definitionRevision = (xml: string): string =>
  createHash('sha256').update(xml).digest('hex');

export interface DefinitionFacts {
  tuning?: Record<string, string>;
  vcpus: number | null;
  memoryMiB: number | null;
  devices: DefinitionDevice[];
}

/** Reads the editor's view of a domain's XML. Throws `XmlParseError` for text that is not a domain. */
export const readDefinitionXml = (xml: string): DefinitionFacts => {
  const { root } = parseXml(xml, 'domain');
  const vcpu = firstChild(root, 'vcpu');
  const bytes = bytesOf(firstChild(root, 'memory'), 'KiB');
  return {
    vcpus: vcpu ? integerOf(textOf(vcpu)) : null,
    memoryMiB: bytes === null ? null : Math.round(bytes / MIB),
    tuning: readTuning(root),
    devices: listEntries(firstChild(root, 'devices')).map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      summary: summaryOf(entry.kind, entry.fields),
      fields: entry.fields,
      xml: fragmentOf(entry.element),
    })),
  };
};

// ---- writing devices ----

const setText = (element: Element, text: string) => {
  while (element.firstChild) element.removeChild(element.firstChild);
  const owner = element.ownerDocument;
  if (owner) element.appendChild(owner.createTextNode(text));
};

const ensureChild = (
  document: XmlDocument,
  parent: Element,
  name: string,
  attributes: Record<string, string> = {},
): Element => {
  const existing = firstChild(parent, name);
  if (existing) return existing;
  const created = document.createElement(name, attributes);
  insertElementAfter(parent, created, null);
  return created;
};

const setOrRemove = (element: Element, name: string, value: string | null) => {
  if (value === null) removeAttribute(element, name);
  else element.setAttribute(name, value);
};

const str = (value: DefinitionFieldValue | undefined): string | null =>
  typeof value === 'string' ? value : null;

/** Writes the fields that differ from `before` into the element. Everything else in it stays. */
const writeDisk = (
  document: XmlDocument,
  disk: Element,
  fields: DefinitionFields,
  before: DefinitionFields | null,
) => {
  const changed = (...names: string[]) =>
    before === null || names.some((name) => before[name] !== fields[name]);
  if (changed('device') && fields.device !== 'other') {
    disk.setAttribute('device', String(fields.device));
  }
  if (changed('format')) {
    const driver = ensureChild(document, disk, 'driver', { name: 'qemu' });
    setOrRemove(driver, 'type', str(fields.format));
  }
  if (changed('sourceType', 'file', 'pool', 'volume')) {
    const { sourceType } = fields;
    if (
      sourceType === 'file' ||
      sourceType === 'volume' ||
      sourceType === 'none'
    ) {
      disk.setAttribute('type', sourceType === 'volume' ? 'volume' : 'file');
      const old = firstChild(disk, 'source');
      if (old) removeElement(old);
      if (sourceType !== 'none') {
        const source = document.createElement(
          'source',
          sourceType === 'file'
            ? { file: String(fields.file) }
            : { pool: String(fields.pool), volume: String(fields.volume) },
        );
        insertElementAfter(disk, source, firstChild(disk, 'driver'));
      }
    }
  }
  if (changed('target', 'bus')) {
    const target = ensureChild(document, disk, 'target');
    if (changed('target')) target.setAttribute('dev', String(fields.target));
    if (changed('bus')) {
      setOrRemove(target, 'bus', str(fields.bus));
      const address = firstChild(disk, 'address');
      if (before !== null && address) removeElement(address);
    }
  }
  if (changed(...diskLimitFields)) writeDiskLimits(document, disk, fields);
  if (changed('readOnly')) {
    const existing = firstChild(disk, 'readonly');
    if (fields.readOnly && !existing) {
      insertElementAfter(disk, document.createElement('readonly'), null);
    } else if (!fields.readOnly && existing) {
      removeElement(existing);
    }
  }
};

/** Sets the six limits in `<iotune>` and keeps its other settings, such as burst limits. An empty `<iotune>` goes. */
const writeDiskLimits = (
  document: XmlDocument,
  disk: Element,
  fields: DefinitionFields,
) => {
  const iotune = firstChild(disk, 'iotune') ?? document.createElement('iotune');
  if (!iotune.parentNode) {
    insertElementAfter(disk, iotune, firstChild(disk, 'target'));
  }
  for (const field of diskLimitFields) {
    const old = firstChild(iotune, diskLimits[field]);
    if (old) removeElement(old);
    const value = fields[field];
    if (typeof value !== 'number') continue;
    insertElementAfter(
      iotune,
      document.createTextElement(diskLimits[field], String(value)),
      null,
    );
  }
  if (childElements(iotune).length === 0) removeElement(iotune);
};

const writeInterface = (
  document: XmlDocument,
  nic: Element,
  fields: DefinitionFields,
  before: DefinitionFields | null,
) => {
  const changed = (...names: string[]) =>
    before === null || names.some((name) => before[name] !== fields[name]);
  if (changed('sourceType', 'network', 'bridge')) {
    const { sourceType } = fields;
    if (sourceType === 'network' || sourceType === 'bridge') {
      nic.setAttribute('type', sourceType);
      const old = firstChild(nic, 'source');
      if (old) removeElement(old);
      const source = document.createElement('source', {
        [sourceType]: String(fields[sourceType]),
      });
      insertElementAfter(nic, source, null);
    }
  }
  if (changed('mac')) {
    ensureChild(document, nic, 'mac').setAttribute(
      'address',
      String(fields.mac),
    );
  }
  if (changed('model')) {
    const existing = firstChild(nic, 'model');
    if (fields.model === null) {
      if (existing) removeElement(existing);
    } else {
      ensureChild(document, nic, 'model').setAttribute(
        'type',
        String(fields.model),
      );
    }
    const address = firstChild(nic, 'address');
    if (before !== null && address) removeElement(address);
  }
};

const writeGraphics = (
  document: XmlDocument,
  graphics: Element,
  fields: DefinitionFields,
  before: DefinitionFields | null,
) => {
  const changed = (...names: string[]) =>
    before === null || names.some((name) => before[name] !== fields[name]);
  if (changed('type') && fields.type !== 'other') {
    graphics.setAttribute('type', String(fields.type));
    if (before !== null) removeAttribute(graphics, 'websocket');
  }
  if (!changed('listen', 'address', 'port')) return;
  const { listen } = fields;
  if (listen !== 'address' && listen !== 'socket' && listen !== 'none') return;
  for (const old of childElements(graphics, 'listen')) removeElement(old);
  removeAttribute(graphics, 'listen');
  removeAttribute(graphics, 'socket');
  const element = document.createElement(
    'listen',
    listen === 'address'
      ? {
          type: 'address',
          ...(fields.address ? { address: String(fields.address) } : {}),
        }
      : { type: listen },
  );
  insertElementAfter(graphics, element, null);
  if (listen === 'address') {
    if (fields.address) graphics.setAttribute('listen', String(fields.address));
    if (fields.port === null) {
      graphics.setAttribute('port', '-1');
      graphics.setAttribute('autoport', 'yes');
    } else {
      graphics.setAttribute('port', String(fields.port));
      graphics.setAttribute('autoport', 'no');
    }
  } else {
    removeAttribute(graphics, 'port');
    removeAttribute(graphics, 'autoport');
  }
};

const writers: Readonly<
  Record<
    FieldDeviceKind,
    (
      document: XmlDocument,
      element: Element,
      fields: DefinitionFields,
      before: DefinitionFields | null,
    ) => void
  >
> = { disk: writeDisk, interface: writeInterface, graphics: writeGraphics };

/** A copy of a device's element with other fields. What no field shows stays. */
export const withDeviceFields = (
  document: XmlDocument,
  device: { kind: FieldDeviceKind; element: Element; fields: DefinitionFields },
  fields: DefinitionFields,
): Element => {
  const copy = device.element.cloneNode(true) as Element;
  writers[device.kind](document, copy, fields, device.fields);
  return copy;
};

const randomMac = () =>
  `52:54:00:${randomBytes(3)
    .toString('hex')
    .replace(/(..)(?=.)/g, '$1:')}`;

// ---- editing a definition ----

export interface DefinitionEdit {
  /** The edited XML; null when there are errors or nothing changes. */
  xml: string | null;
  errors: DefinitionError[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const inRange = (value: unknown, min: number, max: number) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

const applyResources = (
  document: XmlDocument,
  root: Element,
  resources: { vcpus: number; memoryMiB: number },
  errors: DefinitionError[],
): boolean => {
  const bad = (field: string) =>
    errors.push({ deviceId: null, field, code: 'invalid' });
  if (!inRange(resources.vcpus, 1, MAX_VCPUS)) bad('vcpus');
  if (!inRange(resources.memoryMiB, MIN_MEMORY_MIB, MAX_MEMORY_MIB)) {
    bad('memoryMiB');
  }
  if (errors.length > 0) return false;
  const current = resourcesOf(root);
  let changed = false;
  if (current.vcpus !== resources.vcpus) {
    changed = true;
    let vcpu = firstChild(root, 'vcpu');
    if (!vcpu) {
      vcpu = document.createElement('vcpu');
      insertElementAfter(
        root,
        vcpu,
        firstChild(root, 'currentMemory') ?? firstChild(root, 'memory'),
      );
    }
    setText(vcpu, String(resources.vcpus));
    const live = integerOf(attribute(vcpu, 'current'));
    if (live !== null && live > resources.vcpus) {
      vcpu.setAttribute('current', String(resources.vcpus));
    }
  }
  if (current.memoryMiB !== resources.memoryMiB) {
    changed = true;
    let memory = firstChild(root, 'memory');
    if (!memory) {
      memory = document.createElement('memory');
      insertElementAfter(
        root,
        memory,
        firstChild(root, 'uuid') ?? firstChild(root, 'name'),
      );
    }
    const kib = String(resources.memoryMiB * 1024);
    memory.setAttribute('unit', 'KiB');
    setText(memory, kib);
    const balloon = firstChild(root, 'currentMemory');
    if (balloon) {
      balloon.setAttribute('unit', 'KiB');
      setText(balloon, kib);
    }
  }
  return changed;
};

/** A domain's processors and memory. */
export const resourcesOf = (root: Element) => {
  const vcpu = firstChild(root, 'vcpu');
  const bytes = bytesOf(firstChild(root, 'memory'), 'KiB');
  return {
    vcpus: vcpu ? integerOf(textOf(vcpu)) : null,
    memoryMiB: bytes === null ? null : Math.round(bytes / MIB),
  };
};

/** The fragment as an element of `document`, or the code that refuses it. */
const importFragment = (
  document: XmlDocument,
  kind: DefinitionDeviceKind,
  xml: string,
): { element: Element } | { code: DefinitionErrorCode } => {
  if (
    typeof xml !== 'string' ||
    xml.length === 0 ||
    Buffer.byteLength(xml) > MAX_FRAGMENT_LENGTH
  ) {
    return { code: 'xml_invalid' };
  }
  let root: Element;
  try {
    ({ root } = parseXml(xml));
  } catch (error) {
    if (error instanceof XmlParseError) return { code: 'xml_invalid' };
    throw error;
  }
  if (root.namespaceURI || root.nodeName !== kind)
    return { code: 'kind_changed' };
  return { element: document.importElement(root) };
};

interface Draft {
  label: string;
  kind: DefinitionDeviceKind;
  element: Element;
}

const addDevicesElement = (document: XmlDocument): Element => {
  const devices = document.createElement('devices');
  insertElementAfter(document.root, devices, null);
  return devices;
};

/**
 * Applies a change to a domain's XML: validates the whole change first and
 * edits only when every part is fine. Values reach the document only through
 * the DOM (attributes and text are escaped on writing) after the field rules
 * accepted them; a person's XML fragment is parsed without entities, its
 * element name is checked and its identity must stay the device's own.
 * Throws `XmlParseError` for text that is not a domain document.
 */
export const editDefinitionXml = (
  xml: string,
  change: Pick<MachineDefinitionChange, 'resources' | 'devices' | 'tuning'>,
): DefinitionEdit => {
  const errors: DefinitionError[] = [];
  const document = parseXml(xml, 'domain');
  const { root } = document;
  const devices = firstChild(root, 'devices') ?? addDevicesElement(document);
  const operations: DefinitionDeviceOperation[] = change.devices;
  if (operations.length > MAX_OPERATIONS) {
    return {
      xml: null,
      errors: [{ deviceId: null, field: 'devices', code: 'limit' }],
    };
  }
  const cpu = firstChild(root, 'cpu');
  const resizeTopology =
    change.resources &&
    cpu &&
    firstChild(cpu, 'topology') &&
    resourcesOf(root).vcpus !== change.resources.vcpus;
  let changed = change.resources
    ? applyResources(document, root, change.resources, errors)
    : false;

  const tuning = resizeTopology
    ? { sockets: readTuning(root).sockets, ...change.tuning }
    : change.tuning;
  if (tuning && Object.keys(tuning).length) {
    if (!applyTuning(document, tuning))
      return {
        xml: null,
        errors: [{ deviceId: null, field: null, code: 'invalid' }],
      };
    changed = true;
  }
  const entries = new Map(
    listEntries(devices).map((entry) => [entry.id, entry]),
  );
  const handled = new Set<string>();
  const drafts: Draft[] = [];
  const removed = new Set<Element>();
  const fail = (
    deviceId: string,
    field: string | null,
    code: DefinitionErrorCode,
  ): null => {
    errors.push({ deviceId, field, code });
    return null;
  };

  operations.forEach((operation, index) => {
    if (operation.op === 'add') {
      addDevice(
        document,
        devices,
        operation,
        operation.clientId ?? `new:${index}`,
      );
      return;
    }
    const entry = entries.get(operation.id);
    if (!entry) return fail(operation.id, null, 'not_found');
    if (handled.has(operation.id)) return fail(operation.id, null, 'duplicate');
    handled.add(operation.id);
    changed = true;
    if (operation.op === 'remove') {
      removed.add(entry.element);
      return;
    }
    updateDevice(document, entry, operation);
  });

  function addDevice(
    doc: XmlDocument,
    parent: Element,
    operation: Extract<DefinitionDeviceOperation, { op: 'add' }>,
    label: string,
  ) {
    const kind = operation.kind;
    if (!definitionDeviceKinds.includes(kind)) {
      return fail(label, 'kind', 'invalid');
    }
    changed = true;
    const created = fromFieldsOrXml(
      doc,
      kind,
      label,
      operation.fields,
      operation.xml,
      supportsDeviceFields(kind) ? defaults[kind]() : {},
      null,
    );
    if (!created) return;
    const last = childElements(parent, kind).at(-1) ?? null;
    insertElementAfter(parent, created, last);
    drafts.push({ label, kind, element: created });
  }

  function updateDevice(
    doc: XmlDocument,
    entry: Entry,
    operation: Extract<DefinitionDeviceOperation, { op: 'update' }>,
  ) {
    const created = fromFieldsOrXml(
      doc,
      entry.kind,
      entry.id,
      operation.fields,
      operation.xml,
      entry.fields,
      entry,
    );
    if (!created) return;
    if (created !== entry.element) {
      entry.element.parentNode?.replaceChild(created, entry.element);
    }
    drafts.push({ label: entry.id, kind: entry.kind, element: created });
  }

  /**
   * The device's element from the given fields (applied over `base`) or XML,
   * or null with the errors recorded. For an update `entry` is the device and
   * the same element comes back, edited in place.
   */
  function fromFieldsOrXml(
    doc: XmlDocument,
    kind: DefinitionDeviceKind,
    label: string,
    rawFields: Record<string, unknown> | undefined,
    fragment: string | undefined,
    base: DefinitionFields,
    entry: Entry | null,
  ): Element | null {
    const hasFields = rawFields !== undefined;
    const hasXml = fragment !== undefined;
    if (hasFields && hasXml) {
      fail(label, 'xml', 'invalid');
      return null;
    }
    if (!hasXml) {
      const raw = hasFields && isRecord(rawFields) ? rawFields : {};
      if (hasFields && !isRecord(rawFields)) {
        fail(label, 'fields', 'invalid');
        return null;
      }
      if (entry && !hasFields) {
        fail(label, 'fields', 'required');
        return null;
      }
      if (!supportsDeviceFields(kind)) return fail(label, 'xml', 'required');
      return fromFields(doc, kind, label, raw, base, entry);
    }
    return fromXml(doc, kind, label, fragment, entry);
  }

  function fromFields(
    doc: XmlDocument,
    kind: FieldDeviceKind,
    label: string,
    raw: Record<string, unknown>,
    base: DefinitionFields,
    entry: Entry | null,
  ): Element | null {
    const identity = identityField[kind];
    const problems: FieldProblem[] = [];
    if (
      entry &&
      identity &&
      identity in raw &&
      raw[identity] !== base[identity]
    ) {
      const value = raw[identity];
      const same =
        typeof value === 'string' &&
        typeof base[identity] === 'string' &&
        value.toLowerCase() === base[identity];
      if (!same) problems.push({ field: identity, code: 'immutable' });
    }
    const rest = Object.fromEntries(
      Object.entries(raw).filter(
        ([name]) => !problems.some((problem) => problem.field === name),
      ),
    );
    const merged = mergeFields(kind, rest, base);
    problems.push(...merged.problems);
    if (!entry && kind === 'interface' && merged.fields.mac === null) {
      merged.fields.mac = randomMac();
    }
    const settled = settle(kind, merged.fields);
    problems.push(...settled.problems);
    if (problems.length > 0) {
      const seen = new Set<string>();
      for (const problem of problems) {
        const key = `${problem.field}/${problem.code}`;
        if (seen.has(key)) continue;
        seen.add(key);
        fail(label, problem.field, problem.code);
      }
      return null;
    }
    const element = entry?.element ?? doc.createElement(kind);
    writers[kind](doc, element, settled.fields, entry ? entry.fields : null);
    return element;
  }

  function fromXml(
    doc: XmlDocument,
    kind: DefinitionDeviceKind,
    label: string,
    fragment: string,
    entry: Entry | null,
  ): Element | null {
    if (entry && hasCookies(entry.element))
      return fail(label, 'xml', 'unsupported');
    const imported = importFragment(doc, kind, fragment);
    if ('code' in imported) {
      fail(label, 'xml', imported.code);
      return null;
    }
    const { element } = imported;
    if (!supportsDeviceFields(kind)) return element;
    const fields = readers[kind](element);
    const identity = identityField[kind];
    if (identity) {
      const value = fields[identity];
      if (!entry && kind === 'interface' && !value) {
        const mac = doc.createElement('mac', { address: randomMac() });
        insertElementAfter(element, mac, null);
      } else if (value === null || value === undefined) {
        return fail(label, 'xml', entry ? 'id_changed' : 'invalid');
      }
      if (entry && value !== entry.fields[identity]) {
        return fail(label, 'xml', 'id_changed');
      }
    }
    if (entry && kind === 'graphics') {
      const password = entry.element.getAttribute('passwd');
      if (
        entry.element.hasAttribute('passwd') &&
        !element.hasAttribute('passwd')
      ) {
        element.setAttribute('passwd', password ?? '');
      }
    }
    return element;
  }

  for (const element of removed) removeElement(element);

  if (change.tuning?.bootOrder !== undefined) {
    const ids = change.tuning.bootOrder.split(',').filter(Boolean);
    const candidates = new Map(
      [...entries.values()]
        .filter((entry) => !removed.has(entry.element))
        .map((entry) => [entry.id, entry.element]),
    );
    for (const draft of drafts) candidates.set(draft.label, draft.element);
    const ordered = ids.map((id) => candidates.get(id));
    const os = firstChild(root, 'os');
    if (
      !os ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      ordered.some(
        (element) =>
          !element ||
          (!['disk', 'interface', 'hostdev'].includes(element.tagName) &&
            !firstChild(element, 'boot')),
      )
    ) {
      errors.push({ deviceId: null, field: 'bootOrder', code: 'invalid' });
    } else {
      for (const boot of childElements(os, 'boot')) removeElement(boot);
      for (const element of childElements(devices)) {
        const boot = firstChild(element, 'boot');
        if (boot) removeElement(boot);
      }
      ordered.forEach((element, index) =>
        ensureChild(document, element!, 'boot').setAttribute(
          'order',
          String(index + 1),
        ),
      );
    }
  }

  // Identities stay unique across the final devices.
  for (const kind of ['disk', 'interface'] as const) {
    const field = identityField[kind];
    if (!field) continue;
    const seen = new Set<string>();
    for (const element of childElements(devices, kind)) {
      const value = readers[kind](element)[field];
      if (typeof value !== 'string') continue;
      if (!seen.has(value)) {
        seen.add(value);
        continue;
      }
      const draft = drafts.find((candidate) => candidate.element === element);
      if (draft) fail(draft.label, field, 'duplicate');
    }
  }

  if (errors.length > 0) return { xml: null, errors };
  return { xml: changed ? document.serialize() : null, errors };
};

function bootDeviceIds(root: Element): string {
  const entries = listEntries(firstChild(root, 'devices'));
  const explicit = entries
    .filter((entry) => firstChild(entry.element, 'boot'))
    .sort(
      (a, b) =>
        Number(textAttribute(firstChild(a.element, 'boot'), 'order')) -
        Number(textAttribute(firstChild(b.element, 'boot'), 'order')),
    );
  if (explicit.length) return explicit.map((entry) => entry.id).join(',');
  const os = firstChild(root, 'os');
  const categories = os
    ? childElements(os, 'boot').map((element) => attribute(element, 'dev'))
    : [];
  const order = categories.length ? categories : ['hd'];
  return order
    .flatMap((category) =>
      entries
        .filter((entry) => {
          if (category === 'network') return entry.kind === 'interface';
          if (entry.kind !== 'disk') return false;
          const type = entry.fields.device;
          return category === 'cdrom'
            ? type === 'cdrom'
            : category === 'fd'
              ? type === 'floppy'
              : type === 'disk' || type === 'lun';
        })
        .map((entry) => entry.id),
    )
    .join(',');
}

function readTuning(root: Element) {
  const cpu = firstChild(root, 'cpu'),
    os = firstChild(root, 'os'),
    vcpu = firstChild(root, 'vcpu'),
    back = firstChild(root, 'memoryBacking'),
    tune = firstChild(root, 'cputune');
  const top = cpu && firstChild(cpu, 'topology');
  const boot = os && firstChild(os, 'boot');
  const devices = firstChild(root, 'devices');
  return {
    model: textAttribute(cpu, 'mode') ?? 'default',
    sockets: textAttribute(top, 'sockets') ?? '1',
    threads: textAttribute(top, 'threads') ?? '1',
    cpuset: textAttribute(vcpu, 'cpuset') ?? '',
    shares: (tune && textOf(firstChild(tune, 'shares'))) ?? '',
    boot:
      devices && devices.getElementsByTagName('boot').length
        ? 'per-device'
        : (textAttribute(boot, 'dev') ?? 'hd'),
    bootOrder: bootDeviceIds(root),
    menu:
      os && textAttribute(firstChild(os, 'bootmenu'), 'enable') === 'yes'
        ? 'yes'
        : 'no',
    pages: back && firstChild(back, 'hugepages') ? 'huge' : 'standard',
  };
}

function applyTuning(doc: XmlDocument, patch: Record<string, string>) {
  const root = doc.root,
    base = readTuning(root);
  for (const [key, value] of Object.entries(patch)) {
    if (
      !Object.hasOwn(base, key) ||
      typeof value !== 'string' ||
      value.length > (key === 'bootOrder' ? 16384 : 512)
    )
      return false;
  }
  const next = { ...base, ...patch };
  if ('sockets' in patch || 'threads' in patch) {
    const cpu = ensureChild(doc, root, 'cpu'),
      top = ensureChild(doc, cpu, 'topology');
    const n = resourcesOf(root).vcpus;
    if (
      !n ||
      ![next.sockets, next.threads].every((x) => /^[1-9]\d{0,2}$/.test(x))
    )
      return false;
    const cores =
      n /
      (Number(next.sockets) *
        Number(next.threads) *
        Number(attribute(top, 'dies') ?? 1) *
        Number(attribute(top, 'clusters') ?? 1));
    if (!Number.isInteger(cores) || cores < 1) return false;
    top.setAttribute('sockets', next.sockets);
    top.setAttribute('threads', next.threads);
    top.setAttribute('cores', String(cores));
  }
  if ('model' in patch) {
    if (!['host-model', 'host-passthrough'].includes(next.model)) return false;
    const cpu = ensureChild(doc, root, 'cpu');
    if (firstChild(cpu, 'model') || firstChild(cpu, 'vendor')) return false;
    cpu.setAttribute('mode', next.model);
  }
  if ('cpuset' in patch) {
    const vcpu = firstChild(root, 'vcpu');
    if (
      !vcpu ||
      attribute(vcpu, 'placement') === 'auto' ||
      (next.cpuset &&
        !/^\d{1,5}(-\d{1,5})?(,\d{1,5}(-\d{1,5})?)*$/.test(next.cpuset))
    )
      return false;
    setOrRemove(vcpu, 'cpuset', next.cpuset || null);
  }
  if ('shares' in patch) {
    if (
      next.shares &&
      (!/^\d{1,6}$/.test(next.shares) ||
        Number(next.shares) < 1 ||
        Number(next.shares) > 262144)
    )
      return false;
    const shares = ensureChild(
      doc,
      ensureChild(doc, root, 'cputune'),
      'shares',
    );
    if (next.shares) setText(shares, next.shares);
    else removeElement(shares);
  }
  if ('boot' in patch || 'menu' in patch) {
    const os = firstChild(root, 'os');
    if (!os) return false;
    if ('menu' in patch) {
      if (!['yes', 'no'].includes(next.menu)) return false;
      ensureChild(doc, os, 'bootmenu').setAttribute('enable', next.menu);
    }
    if ('boot' in patch) {
      if (
        base.boot === 'per-device' ||
        !['hd', 'network', 'cdrom', 'fd'].includes(next.boot)
      )
        return false;
      const boots = childElements(os, 'boot'),
        existing = boots.find((b) => attribute(b, 'dev') === next.boot);
      if (existing && boots[0] !== existing)
        os.insertBefore(existing, boots[0]);
      if (!existing)
        insertElementAfter(
          os,
          doc.createElement('boot', { dev: next.boot }),
          firstChild(os, 'type'),
        );
    }
  }
  if ('pages' in patch) {
    if (!['huge', 'standard'].includes(next.pages)) return false;
    const back = ensureChild(doc, root, 'memoryBacking'),
      pages = firstChild(back, 'hugepages');
    if (next.pages === 'huge') ensureChild(doc, back, 'hugepages');
    else if (pages) {
      if (firstChild(pages, 'page')) return false;
      removeElement(pages);
    }
  }
  return true;
}
