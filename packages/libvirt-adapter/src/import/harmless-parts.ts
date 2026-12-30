import type { Element } from '@xmldom/xmldom';
import type {
  ImportPresence,
  ImportReach,
  ImportReachKind,
} from '../contracts/libvirt-machine-import';
import {
  attribute,
  childElements,
  firstChild,
  textOf,
} from '../xml/xml-document';

/** What the host says about the things a file names. */
export interface ReachContext {
  /** Whether a storage pool of the host has the file. */
  inPools(path: string): boolean;
  /** Whether the file is a firmware that the host offers to every machine. */
  isHostFirmware(path: string): boolean;
  /** What the host has where a device key of `hostDeviceKey` points. */
  device(key: string): { presence: ImportPresence; name: string | null };
}

type Look = (
  element: Element,
  part: string,
  context: ReachContext,
) => ImportReach[];

/**
 * What is known about an element. `anything` is harmless with all that is in
 * it, apart from paths of the host. `private` is not looked into: libvirt only
 * keeps it. An object names the harmless children, and a function looks itself.
 */
type Known = 'anything' | 'private' | Look | { [child: string]: Known };

const QEMU_NAMESPACE = 'http://libvirt.org/schemas/domain/qemu/1.0';
const MAX_VALUE_LENGTH = 500;

const cut = (value: string | null): string | null =>
  value !== null && value.length > MAX_VALUE_LENGTH
    ? `${value.slice(0, MAX_VALUE_LENGTH)}…`
    : value;

const reach = (
  kind: ImportReachKind,
  part: string,
  value: string | null,
  device: ImportReach['device'] = null,
): ImportReach => ({ kind, part, value: cut(value), device });

const attributesOf = (element: Element) => [...element.attributes];

const isHostPath = (value: string) => value.trim().startsWith('/');

const hasParentSegment = (path: string) => path.split('/').includes('..');

const isBelow = (path: string, directories: readonly string[]) =>
  !hasParentSegment(path) &&
  directories.some((directory) => path.startsWith(directory));

/** Paths that libvirt itself puts into a definition. */
const ownPaths: ReadonlySet<string> = new Set([
  '/dev/urandom',
  '/dev/random',
  '/dev/net/tun',
  '/dev/vhost-net',
]);

/** libvirt makes the sockets of guest channels here, and names them anew for each machine. */
const channelDirectories = [
  '/var/lib/libvirt/qemu/channel/',
  '/var/run/libvirt/qemu/channel/',
  '/run/libvirt/qemu/channel/',
];

const nvramDirectories = [
  '/var/lib/libvirt/qemu/nvram/',
  '/etc/libvirt/qemu/nvram/',
];

/** Where distributions put the empty variables of their firmware. */
const firmwareDirectories = ['/usr/share/', '/usr/local/share/qemu/'];

const pathsHere = (
  element: Element,
  part: string,
  context: ReachContext,
): ImportReach[] => {
  const values = attributesOf(element).map(({ value }) => value);
  if (childElements(element).length === 0) values.push(textOf(element) ?? '');
  return values
    .filter(
      (value) =>
        isHostPath(value) && !ownPaths.has(value) && !context.inPools(value),
    )
    .map((value) => reach('host_file', part, value));
};

const describe = (element: Element): string | null => {
  const words = attributesOf(element).map(
    ({ name, value }) => `${name}="${value}"`,
  );
  const text = childElements(element).length === 0 ? textOf(element) : null;
  return [...words, ...(text ? [text] : [])].join(' ') || null;
};

const look = (
  element: Element,
  known: Known | undefined,
  part: string,
  context: ReachContext,
): ImportReach[] => {
  if (known === undefined) return [reach('other', part, describe(element))];
  if (known === 'private') return [];
  if (typeof known === 'function') return known(element, part, context);
  return [
    ...pathsHere(element, part, context),
    ...childElements(element).flatMap((child) =>
      look(
        child,
        known === 'anything' ? known : ownOf(known, child.nodeName),
        `${part}/${child.nodeName}`,
        context,
      ),
    ),
  ];
};

const ownOf = (known: Record<string, Known>, name: string) =>
  Object.hasOwn(known, name) ? known[name] : undefined;

/** Looks at an element whose own special part was already judged. */
const lookInside = (
  element: Element,
  known: Record<string, Known>,
  part: string,
  context: ReachContext,
) =>
  childElements(element).flatMap((child) =>
    look(
      child,
      ownOf(known, child.nodeName),
      `${part}/${child.nodeName}`,
      context,
    ),
  );

const hexOf = (element: Element, name: string, length: number) => {
  const value = Number(attribute(element, name) ?? 0);
  return Number.isInteger(value) && value >= 0
    ? value.toString(16).padStart(length, '0')
    : null;
};

const pciKey = (address: Element | null): string | null => {
  if (!address) return null;
  const domain = hexOf(address, 'domain', 4);
  const bus = hexOf(address, 'bus', 2);
  const slot = hexOf(address, 'slot', 2);
  const fn = hexOf(address, 'function', 1);
  return domain && bus && slot && fn ? `${domain}:${bus}:${slot}.${fn}` : null;
};

const usbKey = (source: Element): string | null => {
  const id = (name: string) => {
    const child = firstChild(source, name);
    return child && hexOf(child, 'id', 4);
  };
  const vendor = id('vendor');
  const product = id('product');
  if (vendor && product) return `${vendor}:${product}`;
  const address = firstChild(source, 'address');
  const bus = address && attribute(address, 'bus');
  const device = address && attribute(address, 'device');
  return bus && device ? `${bus}.${device}` : null;
};

/**
 * Names the device of the host that a `<hostdev>` or a passthrough card takes,
 * such as `pci 0000:01:00.0`, or null when it is of a kind libvirt cannot be asked about.
 */
export const hostDeviceKey = (element: Element): string | null => {
  const source = firstChild(element, 'source');
  if (!source) return null;
  const type = attribute(element, 'type');
  let key: string | null = null;
  if (type === 'usb') key = usbKey(source);
  else if (type === 'mdev') {
    const address = firstChild(source, 'address');
    key = address && (attribute(address, 'uuid')?.toLowerCase() ?? null);
  } else if (type === 'pci' || element.nodeName === 'interface') {
    key = pciKey(firstChild(source, 'address'));
  }
  if (!key) return null;
  return `${type === 'usb' || type === 'mdev' ? type : 'pci'} ${key}`;
};

const hostDevice: Look = (element, part, context) => {
  const key = hostDeviceKey(element);
  const source = firstChild(element, 'source');
  const named =
    key ??
    (source &&
      [describe(source), ...childElements(source).map(describe)]
        .filter(Boolean)
        .join(' '));
  return [
    reach(
      'host_device',
      part,
      named || null,
      key ? context.device(key) : { presence: 'unchecked', name: null },
    ),
    ...lookInside(
      element,
      {
        source: 'private',
        driver: 'anything',
        address: 'anything',
        alias: 'anything',
        boot: 'anything',
        rom: 'anything',
        teaming: 'anything',
        mac: 'anything',
        model: 'anything',
        vlan: 'anything',
        virtualport: 'anything',
        target: 'anything',
        readonly: 'anything',
        shareable: 'anything',
        acpi: 'anything',
      },
      part,
      context,
    ),
  ];
};

const sharedFolder: Look = (element, part) => {
  const source = firstChild(element, 'source');
  const names = ['dir', 'file', 'dev', 'socket', 'name'];
  const value = source
    ? names.map((name) => attribute(source, name)).find(Boolean)
    : null;
  return [reach('shared_folder', part, value ?? null)];
};

/** A disk is judged by what its image is, so only what surrounds the image is looked at here. */
const disk: Look = (element, part, context) =>
  lookInside(
    element,
    {
      source: (source, sourcePart, of) =>
        lookInside(
          source,
          {
            host: 'private',
            auth: 'anything',
            encryption: 'anything',
            slices: 'anything',
            address: 'anything',
            snapshot: 'anything',
            config: 'anything',
            ssl: 'anything',
            cookies: 'anything',
            timeout: 'anything',
            readahead: 'anything',
            initiator: 'anything',
            seclabel: 'anything',
            reservations: 'anything',
          },
          sourcePart,
          of,
        ),
      driver: 'anything',
      target: 'anything',
      backingStore: 'anything',
      mirror: 'anything',
      address: 'anything',
      alias: 'anything',
      auth: 'anything',
      blockio: 'anything',
      boot: 'anything',
      encryption: 'anything',
      geometry: 'anything',
      iotune: 'anything',
      throttlefilters: 'anything',
      product: 'anything',
      readonly: 'anything',
      serial: 'anything',
      shareable: 'anything',
      transient: 'anything',
      vendor: 'anything',
      wwn: 'anything',
    },
    part,
    context,
  );

const guestCards: ReadonlySet<string> = new Set([
  'network',
  'bridge',
  'direct',
  'user',
]);

const script: Look = (element, part) => {
  const path = attribute(element, 'path');
  return path ? [reach('script', part, path)] : [];
};

const card: Look = (element, part, context) => {
  const type = attribute(element, 'type') ?? '';
  if (type === 'hostdev') return hostDevice(element, part, context);
  return [
    ...(guestCards.has(type)
      ? []
      : [reach('other', part, describe(element) ?? type)]),
    ...lookInside(
      element,
      {
        script,
        downscript: script,
        source: 'anything',
        mac: 'anything',
        model: 'anything',
        target: 'anything',
        address: 'anything',
        alias: 'anything',
        backend: 'anything',
        backenddomain: 'anything',
        bandwidth: 'anything',
        boot: 'anything',
        coalesce: 'anything',
        driver: 'anything',
        filterref: 'anything',
        guest: 'anything',
        ip: 'anything',
        link: 'anything',
        mtu: 'anything',
        port: 'anything',
        portForward: 'anything',
        portOptions: 'anything',
        rom: 'anything',
        route: 'anything',
        teaming: 'anything',
        tune: 'anything',
        virtualport: 'anything',
        vlan: 'anything',
      },
      part,
      context,
    ),
  ];
};

/** The ends of a guest's port that stay between the guest, libvirt and Rebroid. */
const quietChannels: ReadonlySet<string> = new Set([
  'pty',
  'null',
  'vc',
  'spicevmc',
  'spiceport',
  'qemu-vdagent',
]);

const channel: Look = (element, part, context) => {
  const type = attribute(element, 'type') ?? 'pty';
  const inside = lookInside(
    element,
    {
      source: 'private',
      protocol: 'private',
      target: 'anything',
      address: 'anything',
      alias: 'anything',
      log: 'anything',
      acpi: 'anything',
    },
    part,
    context,
  );
  if (quietChannels.has(type)) return inside;
  const sources = childElements(element, 'source');
  const path = sources.map((source) => attribute(source, 'path')).find(Boolean);
  const listens = sources.every(
    (source) => attribute(source, 'mode') !== 'connect',
  );
  const isOwnSocket =
    type === 'unix' && listens && (!path || isBelow(path, channelDirectories));
  if (isOwnSocket) return inside;
  const where = sources.map(describe).filter(Boolean).join(' ');
  return [
    reach('host_channel', part, [type, where].filter(Boolean).join(' ')),
    ...inside,
  ];
};

const loopback: ReadonlySet<string> = new Set([
  '127.0.0.1',
  '::1',
  'localhost',
]);

const quietScreens: ReadonlySet<string> = new Set([
  'vnc',
  'spice',
  'egl-headless',
]);

const screen: Look = (element, part, context) => {
  const type = attribute(element, 'type') ?? '';
  const listens = childElements(element, 'listen');
  const places = listens.length
    ? listens.map(
        (listen) =>
          attribute(listen, 'address') ?? attribute(listen, 'network'),
      )
    : [attribute(element, 'listen')];
  return [
    ...(quietScreens.has(type) ? [] : [reach('other', part, type)]),
    ...places.flatMap((place) =>
      place && !loopback.has(place)
        ? [reach('network_listen', part, `${type} ${place}`)]
        : [],
    ),
    ...pathsHere(element, part, context),
    ...lookInside(
      element,
      {
        listen: (listen, listenPart, of) => pathsHere(listen, listenPart, of),
        channel: 'anything',
        clipboard: 'anything',
        filetransfer: 'anything',
        gl: 'anything',
        image: 'anything',
        jpeg: 'anything',
        mouse: 'anything',
        playback: 'anything',
        streaming: 'anything',
        zlib: 'anything',
        audio: 'anything',
      },
      part,
      context,
    ),
  ];
};

const quietSound: ReadonlySet<string> = new Set(['none', 'spice']);

/** An element that is harmless when its `type`, or another attribute, has one of these values. */
const only =
  (name: string, values: ReadonlySet<string>): Look =>
  (element, part, context) => {
    const value = attribute(element, name);
    return value === null || values.has(value)
      ? look(element, 'anything', part, context)
      : [reach('other', part, describe(element))];
  };

const randomness: Look = (element, part, context) => {
  const backend = firstChild(element, 'backend');
  const model = backend && attribute(backend, 'model');
  return model === 'egd'
    ? [reach('host_channel', part, describe(backend ?? element))]
    : look(element, 'anything', part, context);
};

const confinement: Look = (element, part) => {
  const type = attribute(element, 'type') ?? 'dynamic';
  const isKept = type === 'dynamic' && attribute(element, 'relabel') !== 'no';
  return isKept ? [] : [reach('unconfined', part, describe(element))];
};

const loader: Look = (element, part, context) => {
  const path = textOf(element);
  return path && !context.isHostFirmware(path)
    ? [reach('host_file', part, path)]
    : [];
};

const nvram: Look = (element, part, context) => {
  const template = attribute(element, 'template');
  const source = firstChild(element, 'source');
  const path = source ? null : textOf(element);
  return [
    ...(template && !isBelow(template, firmwareDirectories)
      ? [reach('host_file', part, template)]
      : []),
    ...(path && !isBelow(path, nvramDirectories)
      ? [reach('host_file', part, path)]
      : []),
    ...(source ? look(source, 'anything', `${part}/source`, context) : []),
  ];
};

const devices: Record<string, Known> = {
  // Kept only when the host lists it.
  emulator: 'private',
  disk,
  interface: card,
  hostdev: hostDevice,
  filesystem: sharedFolder,
  graphics: screen,
  parallel: channel,
  serial: channel,
  console: channel,
  channel,
  redirdev: channel,
  audio: only('type', quietSound),
  smartcard: only('type', new Set(['spicevmc'])),
  seclabel: confinement,
  rng: randomness,
  tpm: 'anything',
  controller: 'anything',
  crypto: 'anything',
  hub: 'anything',
  input: 'anything',
  iommu: 'anything',
  memballoon: 'anything',
  memory: 'anything',
  nvram: 'anything',
  panic: 'anything',
  pstore: 'anything',
  redirfilter: 'anything',
  sound: 'anything',
  video: 'anything',
  vsock: 'anything',
  watchdog: 'anything',
};

/**
 * The parts of a domain XML that stay inside the machine. The table is for
 * showing, not for refusing: whatever it does not name is reported as reaching
 * out, so that something new in libvirt is never taken for harmless.
 */
const domain: Record<string, Known> = {
  name: 'private',
  uuid: 'private',
  title: 'private',
  description: 'private',
  metadata: 'private',
  // The control group, which looks like a path.
  resource: 'private',
  // Weights for devices of the host, which give no access to them.
  blkiotune: 'private',
  seclabel: confinement,
  devices,
  os: {
    loader,
    nvram,
    acpi: 'anything',
    bios: 'anything',
    boot: 'anything',
    bootmenu: 'anything',
    cmdline: 'anything',
    dtb: 'anything',
    firmware: 'anything',
    initrd: 'anything',
    kernel: 'anything',
    smbios: 'anything',
    type: 'anything',
    varstore: 'anything',
  },
  clock: 'anything',
  cpu: 'anything',
  cputune: 'anything',
  currentMemory: 'anything',
  defaultiothread: 'anything',
  features: 'anything',
  genid: 'anything',
  iothreadids: 'anything',
  iothreads: 'anything',
  keywrap: 'anything',
  launchSecurity: 'anything',
  maxMemory: 'anything',
  memory: 'anything',
  memoryBacking: 'anything',
  memtune: 'anything',
  numatune: 'anything',
  on_crash: 'anything',
  on_lockfailure: 'anything',
  on_poweroff: 'anything',
  on_reboot: 'anything',
  perf: 'anything',
  pm: 'anything',
  sysinfo: 'anything',
  throttlegroups: 'anything',
  vcpu: 'anything',
  vcpus: 'anything',
};

const qemuArguments = (element: Element): ImportReach => {
  const values = childElements(element).map(
    (child) =>
      attribute(child, 'value') ??
      describe(child) ??
      child.localName ??
      child.nodeName,
  );
  return reach('qemu_arguments', element.nodeName, values.join(' ') || null);
};

/** Every part of a machine's definition that reaches out of the machine, in the order of the file. */
export const reachingParts = (
  root: Element,
  context: ReachContext,
): ImportReach[] =>
  childElements(root).flatMap((element) =>
    element.namespaceURI === QEMU_NAMESPACE
      ? [qemuArguments(element)]
      : look(
          element,
          ownOf(domain, element.nodeName),
          element.nodeName,
          context,
        ),
  );
