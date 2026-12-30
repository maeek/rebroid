import {
  ConnectListAllNodeDeviceFlags,
  ConnectListAllStoragePoolsFlags,
  DomainXMLFlags,
  type LibvirtClient,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import type { Element } from '@xmldom/xmldom';
import pLimit from 'p-limit';
import { posix } from 'node:path';
import type { SlowCall } from '../connection/host-call';
import { isDriverMissing, libvirtErrorKind } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostInfo } from '../contracts/libvirt-host';
import type { ImportPresence } from '../contracts/libvirt-machine-import';
import { readDomainXml } from '../inventory/domain-xml';
import { READ_CONCURRENCY } from '../inventory/read-calls';
import { formatUuid } from '../inventory/uuid';
import { assertImageStaysInPools } from '../storage/disk-image';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
  type XmlDocument,
} from '../xml/xml-document';
import { integerOf } from '../xml/xml-quantities';
import { hostDeviceKey } from './harmless-parts';
import { imagesOf, volumeKey, type ImageSource } from './import-disks';
import { hostMachineType, type HostMachineType } from './machine-type';

interface HostVolume {
  pool: string;
  name: string;
  path: string;
  /** The image names no file outside the pools. */
  staysInPools: boolean;
}

/** What a file is compared with. An empty list of a capability means that the host does not report it. */
export interface ImportHost {
  arch: string;
  kvm: boolean;
  libvirtVersion: string;
  qemuVersion: string;
  emulators: string[];
  machineTypes: HostMachineType[];
  loaders: string[];
  uefi: boolean;
  secureBoot: boolean;
  videoModels: string[];
  graphics: string[];
  cpuModes: string[];
  /** The CPU models that the host can run; empty when it does not say. */
  cpuModels: string[];
  maxVcpus: number | null;
  cpuCount: number;
  memoryBytes: number;
  /** By `volumeKey` of the source in the file. */
  volumes: ReadonlyMap<string, HostVolume>;
  /** Pools that are off, whose volumes nobody can look up. */
  silentPools: ReadonlySet<string>;
  /** The directories of the running pools. A file in one that is no volume is not there. */
  poolDirectories: string[];
  networks: string[];
  /** The network cards and bridges of the host; null when libvirt cannot list them. */
  hasNetworkDevice: ((name: string) => boolean) | null;
  /** By `hostDeviceKey`. */
  devices: ReadonlyMap<
    string,
    { presence: ImportPresence; name: string | null }
  >;
  /** Files with the firmware variables of other machines; null when one of them cannot be read. */
  usedNvram: ReadonlySet<string> | null;
}

/** Answers null for what this host does not offer, and still fails when the host is lost. */
const ifOffered = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch (error) {
    const kind = libvirtErrorKind(error);
    if (['NotFound', 'Unsupported', 'Failed', 'InvalidState'].includes(kind)) {
      return null;
    }
    throw error;
  }
};

const enumOf = (parent: Element | null, name: string): string[] => {
  const entry =
    parent &&
    childElements(parent, 'enum').find((e) => attribute(e, 'name') === name);
  return entry ? valuesOf(entry) : [];
};

const valuesOf = (parent: Element): string[] =>
  childElements(parent, 'value').flatMap((value) => textOf(value) ?? []);

const isSupported = (element: Element | null): element is Element =>
  element !== null && attribute(element, 'supported') === 'yes';

/** What the host's libvirt can run at all, for one processor architecture. */
const readGuest = (capabilitiesXml: string, wanted: string | null) => {
  const { root } = parseXml(capabilitiesXml, 'capabilities');
  const host = firstChild(root, 'host');
  const cpu = host && firstChild(host, 'cpu');
  const hostArch = (cpu && textOf(firstChild(cpu, 'arch'))) ?? 'x86_64';
  const arch = wanted ?? hostArch;
  const runs = arch === hostArch || (arch === 'i686' && hostArch === 'x86_64');
  const guests = childElements(root, 'guest').flatMap((guest) => {
    const guestArch = firstChild(guest, 'arch');
    return guestArch && attribute(guestArch, 'name') === arch
      ? [guestArch]
      : [];
  });
  // A machine type can stand under each hypervisor as well as under the architecture.
  const scopes = guests.flatMap((guest) => [
    guest,
    ...childElements(guest, 'domain'),
  ]);
  const machineTypes = scopes
    .flatMap((scope) => childElements(scope, 'machine'))
    .flatMap((machine): HostMachineType[] => {
      const name = textOf(machine);
      return name ? [{ name, canonical: attribute(machine, 'canonical') }] : [];
    });
  const emulators = scopes.flatMap(
    (scope) => textOf(firstChild(scope, 'emulator')) ?? [],
  );
  return { arch, runs, emulators, machineTypes };
};

const readDomainCapabilities = (xml: string | null) => {
  const root = xml ? parseXml(xml, 'domainCapabilities').root : null;
  const os = root && firstChild(root, 'os');
  const loader = os && firstChild(os, 'loader');
  const devices = root && firstChild(root, 'devices');
  const cpu = root && firstChild(root, 'cpu');
  const vcpu = root && firstChild(root, 'vcpu');
  const modes = cpu ? childElements(cpu, 'mode').filter(isSupported) : [];
  const custom = modes.find((mode) => attribute(mode, 'name') === 'custom');
  const firmwares = enumOf(os, 'firmware');
  const device = (name: string) => devices && firstChild(devices, name);
  return {
    emulator: root && textOf(firstChild(root, 'path')),
    loaders: isSupported(loader) ? valuesOf(loader) : [],
    uefi: root === null || firmwares.includes('efi'),
    secureBoot: root === null || enumOf(loader, 'secure').includes('yes'),
    videoModels: enumOf(device('video'), 'modelType'),
    graphics: enumOf(device('graphics'), 'type'),
    cpuModes: modes.flatMap((mode) => attribute(mode, 'name') ?? []),
    cpuModels: custom
      ? childElements(custom, 'model')
          .filter((model) => attribute(model, 'usable') !== 'no')
          .flatMap((model) => textOf(model) ?? [])
      : [],
    maxVcpus: vcpu ? integerOf(attribute(vcpu, 'max')) : null,
  };
};

const findVolume = async (
  client: LibvirtClient,
  source: ImageSource,
  signal: AbortSignal,
): Promise<NonnullStorageVol> => {
  const options = { signal };
  if (source.kind === 'path') {
    const { path } = source;
    return (await client.storageVolLookupByPath({ path }, options)).vol;
  }
  const { pool } = await client.storagePoolLookupByName(
    { name: source.pool },
    options,
  );
  return (
    await client.storageVolLookupByName({ pool, name: source.volume }, options)
  ).vol;
};

/** Whether the image is known to name no file outside the pools. A failure to look counts as no. */
const staysInPools = async (
  client: LibvirtClient,
  vol: NonnullStorageVol,
  format: string,
  signal: AbortSignal,
): Promise<boolean> => {
  try {
    await assertImageStaysInPools(client, vol, format, signal);
    return true;
  } catch (error) {
    signal.throwIfAborted();
    if (libvirtErrorKind(error) === 'ConnectionLost') throw error;
    return false;
  }
};

/** What a storage lookup says, apart from a volume: it is not there, or its pool is off. */
const readVolume = async (
  client: LibvirtClient,
  source: ImageSource,
  signal: AbortSignal,
): Promise<HostVolume | 'missing' | 'silent'> => {
  try {
    const vol = await findVolume(client, source, signal);
    const { name: path } = await client.storageVolGetPath({ vol }, { signal });
    return {
      pool: vol.pool,
      name: vol.name,
      path,
      staysInPools: await staysInPools(client, vol, source.format, signal),
    };
  } catch (error) {
    if (isDriverMissing(error)) return 'silent';
    const kind = libvirtErrorKind(error);
    if (kind === 'NotFound') return 'missing';
    if (kind === 'InvalidState') return 'silent';
    throw error;
  }
};

const readPoolDirectories = async (
  client: LibvirtClient,
  signal: AbortSignal,
): Promise<string[]> => {
  const { pools } = await client.connectListAllStoragePools(
    { needResults: 1, flags: ConnectListAllStoragePoolsFlags.ACTIVE },
    { signal },
  );
  const directories = await pLimit(READ_CONCURRENCY).map(pools, (pool) =>
    ifOffered(async () => {
      const { xml } = await client.storagePoolGetXmlDesc(
        { pool, flags: 0 },
        { signal },
      );
      const target = firstChild(parseXml(xml, 'pool').root, 'target');
      return target && textOf(firstChild(target, 'path'));
    }),
  );
  return directories.flatMap((path) => (path ? [posix.normalize(path)] : []));
};

/** The names of node devices, where `net_br0_52_54_00_ab_cd_ef` is the bridge `br0`. */
const readNetworkDevices = async (
  client: LibvirtClient,
  signal: AbortSignal,
): Promise<ImportHost['hasNetworkDevice']> => {
  const listed = await ifOffered(() =>
    client.connectListAllNodeDevices(
      { needResults: 1, flags: ConnectListAllNodeDeviceFlags.CAP_NET },
      { signal },
    ),
  );
  if (!listed || listed.devices.length === 0) return null;
  const names = listed.devices.map(({ name }) => name);
  return (wanted) => {
    const start = `net_${wanted.replace(/[^A-Za-z0-9]/g, '_')}`;
    return names.some((name) => name === start || name.startsWith(`${start}_`));
  };
};

const nameOfDevice = (xml: string) => {
  const capability = firstChild(parseXml(xml, 'device').root, 'capability');
  if (!capability) return null;
  const words = ['vendor', 'product'].flatMap(
    (part) => textOf(firstChild(capability, part)) ?? [],
  );
  return words.join(' ') || null;
};

const readNodeDevice = (
  client: LibvirtClient,
  name: string,
  signal: AbortSignal,
) =>
  ifOffered(
    async () =>
      (await client.nodeDeviceGetXmlDesc({ name, flags: 0 }, { signal })).xml,
  );

/** The USB devices that are plugged in, by both ways a file can name one. */
const readUsbDevices = async (client: LibvirtClient, signal: AbortSignal) => {
  const listed = await ifOffered(() =>
    client.connectListAllNodeDevices(
      { needResults: 1, flags: ConnectListAllNodeDeviceFlags.CAP_USB_DEV },
      { signal },
    ),
  );
  if (!listed) return null;
  const found = new Map<string, string | null>();
  await pLimit(READ_CONCURRENCY).map(listed.devices, async ({ name }) => {
    const xml = await readNodeDevice(client, name, signal);
    const capability =
      xml && firstChild(parseXml(xml, 'device').root, 'capability');
    if (!capability) return;
    const id = (part: string) => {
      const element = firstChild(capability, part);
      return element && attribute(element, 'id')?.replace(/^0x/i, '');
    };
    const number = (part: string) => textOf(firstChild(capability, part));
    found.set(
      `usb ${id('vendor')}:${id('product')}`.toLowerCase(),
      nameOfDevice(xml),
    );
    found.set(`usb ${number('bus')}.${number('device')}`, nameOfDevice(xml));
  });
  return found;
};

const readHostDevices = async (
  client: LibvirtClient,
  keys: readonly string[],
  signal: AbortSignal,
): Promise<ImportHost['devices']> => {
  const usb = keys.some((key) => key.startsWith('usb '))
    ? await readUsbDevices(client, signal)
    : null;
  const entries = await pLimit(READ_CONCURRENCY).map(
    [...new Set(keys)],
    async (
      key,
    ): Promise<[string, { presence: ImportPresence; name: string | null }]> => {
      const [kind, id] = key.split(' ');
      if (kind === 'usb') {
        if (!usb) return [key, { presence: 'unchecked', name: null }];
        return [
          key,
          {
            presence: usb.has(key) ? 'found' : 'missing',
            name: usb.get(key) ?? null,
          },
        ];
      }
      const name = `${kind}_${id.replace(/[^a-z0-9]/g, '_')}`;
      const xml = await readNodeDevice(client, name, signal);
      return [
        key,
        {
          presence: xml ? 'found' : 'missing',
          name: xml && nameOfDevice(xml),
        },
      ];
    },
  );
  return new Map(entries);
};

/** The NVRAM files of the other machines, or null when one of them would not say. */
const readUsedNvram = async (
  client: LibvirtClient,
  uuid: string,
  signal: AbortSignal,
): Promise<ImportHost['usedNvram']> => {
  const { domains } = await client.connectListAllDomains(
    { needResults: 1, flags: 0 },
    { signal },
  );
  const others = domains.filter((dom) => formatUuid(dom.uuid) !== uuid);
  const used = new Set<string>();
  let isComplete = true;
  await pLimit(READ_CONCURRENCY).map(others, async (dom) => {
    try {
      const xml = await readDomainXml(
        client,
        { dom, flags: DomainXMLFlags.INACTIVE },
        signal,
      );
      const os = firstChild(parseXml(xml, 'domain').root, 'os');
      const path = os && textOf(firstChild(os, 'nvram'));
      if (path) used.add(path);
    } catch (error) {
      signal.throwIfAborted();
      const kind = libvirtErrorKind(error);
      if (kind === 'ConnectionLost') throw error;
      // A machine that was deleted meanwhile uses nothing.
      if (kind !== 'NotFound') isComplete = false;
    }
  });
  return isComplete ? used : null;
};

/** Asks the host about everything that `document` names, and nothing else. */
export const readImportHost = async (
  client: LibvirtClient,
  document: XmlDocument,
  { info, uuid }: { info: HostInfo; uuid: string },
  slow: SlowCall,
  signal: AbortSignal,
): Promise<ImportHost> => {
  const options = { signal };
  const { root } = document;
  const os = firstChild(root, 'os');
  const type = os && firstChild(os, 'type');
  const { capabilities } = await client.connectGetCapabilities(options);
  const guest = readGuest(capabilities, type && attribute(type, 'arch'));
  if (!guest.runs) {
    throw new LibvirtAdapterError('Unsupported', undefined, 'import_foreign');
  }
  const kvm = info.kvm && attribute(root, 'type') !== 'qemu';
  const machine = hostMachineType(
    guest.machineTypes,
    type && attribute(type, 'machine'),
  );
  const [domain, node] = await Promise.all([
    ifOffered(() =>
      client.connectGetDomainCapabilities(
        {
          emulatorbin: null,
          arch: guest.arch,
          machine: machine.isListed ? machine.name : null,
          virttype: kvm ? 'kvm' : 'qemu',
          flags: 0,
        },
        options,
      ),
    ),
    client.nodeGetInfo(options),
  ]);
  const offered = readDomainCapabilities(domain?.capabilities ?? null);

  const devices = firstChild(root, 'devices');
  const parts = (name: string) => (devices ? childElements(devices, name) : []);
  const sources = new Map<string, ImageSource>();
  for (const source of parts('disk').flatMap(imagesOf)) {
    // The disk itself comes before its backing images, and says in which format it is read.
    const key = volumeKey(source);
    if (!sources.has(key)) sources.set(key, source);
  }
  const volumes = new Map<string, HostVolume>();
  const silentPools = new Set<string>();
  for (const [key, source] of sources) {
    const volume = await slow((on, slowSignal) =>
      readVolume(on, source, slowSignal),
    );
    if (typeof volume === 'object') volumes.set(key, volume);
    if (volume === 'silent' && source.kind === 'volume') {
      silentPools.add(source.pool);
    }
  }
  const poolDirectories =
    volumes.size < sources.size
      ? await ifOffered(() =>
          slow((on, slowSignal) => readPoolDirectories(on, slowSignal)),
        )
      : [];

  const cards = parts('interface');
  const isOfType = (card: Element, ...types: string[]) =>
    types.includes(attribute(card, 'type') ?? '');
  const networks = cards.some((card) => isOfType(card, 'network'))
    ? await ifOffered(() =>
        client.connectListAllNetworks({ needResults: 1, flags: 0 }, options),
      )
    : null;
  const nvram = os && textOf(firstChild(os, 'nvram'));
  return {
    arch: guest.arch,
    kvm: info.kvm,
    libvirtVersion: info.libvirtVersion,
    qemuVersion: info.qemuVersion,
    emulators: [
      ...new Set([
        ...(offered.emulator ? [offered.emulator] : []),
        ...guest.emulators,
      ]),
    ],
    machineTypes: guest.machineTypes,
    loaders: offered.loaders,
    uefi: offered.uefi,
    secureBoot: offered.secureBoot,
    videoModels: offered.videoModels,
    graphics: offered.graphics,
    cpuModes: offered.cpuModes,
    cpuModels: offered.cpuModels,
    maxVcpus: offered.maxVcpus,
    cpuCount: node.cpus,
    memoryBytes: Number(node.memory) * 1024,
    volumes,
    silentPools,
    poolDirectories: poolDirectories ?? [],
    networks: networks?.nets.map(({ name }) => name) ?? [],
    hasNetworkDevice: cards.some((card) => isOfType(card, 'bridge', 'direct'))
      ? await readNetworkDevices(client, signal)
      : null,
    devices: await readHostDevices(
      client,
      [...parts('hostdev'), ...cards.filter((c) => isOfType(c, 'hostdev'))]
        .map(hostDeviceKey)
        .filter((key) => key !== null),
      signal,
    ),
    usedNvram: nvram ? await readUsedNvram(client, uuid, signal) : new Set(),
  };
};
