import { Injectable, Logger } from '@nestjs/common';
import {
  DomainDefineFlags,
  DomainUndefineFlagsValues,
  DomainXMLFlags,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullStoragePool,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import type { Element } from '@xmldom/xmldom';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import { editConsoleXml } from '../console/console-setup-xml';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import {
  MACHINE_NAME_PATTERN,
  type BlueprintCpuMode,
  type BlueprintDiskBus,
  type BlueprintDiskFormat,
  type BlueprintVideo,
  type BlueprintVolumeRef,
  type LibvirtMachineProvisioningPort,
  type MachineBlueprint,
  type ProvisioningCapabilities,
  type RemovalDisk,
  type RemovalReport,
} from '../contracts/libvirt-machine-provisioning';
import { VOLUME_NAME_PATTERN } from '../contracts/libvirt-storage-pool-lifecycle.port';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { domainHandle } from '../inventory/handles';
import { READ_CONCURRENCY, slowCalls, together } from '../inventory/read-calls';
import { formatUuid, parseUuid, uuidBytes } from '../inventory/uuid';
import {
  attribute,
  childElements,
  firstChild,
  insertElementAfter,
  parseXml,
  removeElement,
  textOf,
  XmlParseError,
  type XmlDocument,
} from '../xml/xml-document';
import { bytesOf, integerOf } from '../xml/xml-quantities';
import {
  blueprintDomainXml,
  indentXml,
  copiedVolumeXml,
  linkedVolumeXml,
  newVolumeXml,
  type BlueprintHost,
} from './blueprint-xml';

const logger = new Logger('LibvirtMachineProvisioning');

/** A full copy of a large image can take a long time; the deadline only bounds the wait. */
const COPY_DEADLINE_MS = 2 * 60 * 60 * 1000;
const CREATE_DEADLINE_MS = 2 * 60 * 1000;
/** libvirt 8.9 added the TPM undefine flags; older daemons refuse unknown flags. */
const TPM_UNDEFINE_SINCE = 8_009_000;
const MAX_VCPUS = 4096;
const MAX_MEMORY_MIB = 16 * 1024 * 1024;
const MAX_DISK_BYTES = 64 * 1024 ** 4;

const diskBuses: readonly BlueprintDiskBus[] = ['virtio', 'sata', 'scsi'];
const videoModels: readonly BlueprintVideo[] = [
  'virtio',
  'qxl',
  'vga',
  'bochs',
];
const cpuModes: readonly BlueprintCpuMode[] = [
  'host-passthrough',
  'host-model',
];

const unsupported = (message: string) =>
  new LibvirtAdapterError('Unsupported', message);

const enumValues = (parent: Element | null, name: string): string[] => {
  if (!parent) return [];
  const entry = childElements(parent, 'enum').find(
    (candidate) => attribute(candidate, 'name') === name,
  );
  return entry
    ? childElements(entry, 'value').flatMap((value) => textOf(value) ?? [])
    : [];
};

const supported = (element: Element | null) =>
  element !== null && attribute(element, 'supported') === 'yes';

const isPositiveInteger = (value: number, max: number) =>
  Number.isSafeInteger(value) && value >= 1 && value <= max;

/** Refuses a blueprint no host could run, before any call. */
const assertBlueprint = (blueprint: MachineBlueprint) => {
  if (!MACHINE_NAME_PATTERN.test(blueprint.name)) {
    throw unsupported('The machine name is not valid.');
  }
  if (!isPositiveInteger(blueprint.vcpus, MAX_VCPUS)) {
    throw unsupported('The CPU count is not valid.');
  }
  if (!isPositiveInteger(blueprint.memoryMib, MAX_MEMORY_MIB)) {
    throw unsupported('The memory size is not valid.');
  }
  for (const disk of blueprint.disks) {
    if (!VOLUME_NAME_PATTERN.test(disk.volume) || disk.volume.includes('..')) {
      throw unsupported('A volume name is not valid.');
    }
    const size = disk.kind === 'existing' ? null : disk.sizeBytes;
    if (size !== null && !isPositiveInteger(size, MAX_DISK_BYTES)) {
      throw unsupported('A disk size is not valid.');
    }
  }
  const names = blueprint.disks
    .filter((disk) => disk.kind !== 'existing')
    .map((disk) => `${disk.poolUuid}/${disk.volume}`);
  if (new Set(names).size !== names.length) {
    throw unsupported('Two new disks have the same volume name.');
  }
};

interface VolumeFacts {
  path: string | null;
  format: string | null;
  capacityBytes: number | null;
}

const volumeFacts = (xml: string): VolumeFacts => {
  const { root } = parseXml(xml, 'volume');
  const target = firstChild(root, 'target');
  const format = target ? firstChild(target, 'format') : null;
  return {
    path: target ? textOf(firstChild(target, 'path')) : null,
    format: format ? attribute(format, 'type') : null,
    capacityBytes: bytesOf(firstChild(root, 'capacity'), 'bytes'),
  };
};

const hostArch = (capabilitiesXml: string): string => {
  const { root } = parseXml(capabilitiesXml, 'capabilities');
  const host = firstChild(root, 'host');
  const cpu = host ? firstChild(host, 'cpu') : null;
  return (cpu ? textOf(firstChild(cpu, 'arch')) : null) ?? 'x86_64';
};

/** The disk's source in a form a pool lookup understands, or null for a source no pool holds. */
type DiskLocation =
  | { kind: 'path'; path: string }
  | { kind: 'volume'; pool: string; volume: string };

const diskLocation = (disk: Element): DiskLocation | null => {
  const source = firstChild(disk, 'source');
  if (!source) return null;
  const type = attribute(disk, 'type');
  if (type === 'volume') {
    const pool = attribute(source, 'pool');
    const volume = attribute(source, 'volume');
    return pool && volume ? { kind: 'volume', pool, volume } : null;
  }
  const path =
    type === 'block' ? attribute(source, 'dev') : attribute(source, 'file');
  return path ? { kind: 'path', path } : null;
};

/**
 * An administrator's edited XML, checked to still name the blueprint's
 * machine and given its UUID, so the machine is the one the caller recorded.
 */
const withIdentity = (xml: string, blueprint: MachineBlueprint): string => {
  let document: XmlDocument;
  try {
    document = parseXml(xml, 'domain');
  } catch (error) {
    if (error instanceof XmlParseError) {
      throw unsupported('The XML is not a domain definition.');
    }
    throw error;
  }
  const { root } = document;
  if (textOf(firstChild(root, 'name')) !== blueprint.name) {
    throw unsupported('The XML must keep the machine name.');
  }
  const existing = firstChild(root, 'uuid');
  if (existing) removeElement(existing);
  const uuid = document.createTextElement('uuid', blueprint.uuid);
  insertElementAfter(root, uuid, firstChild(root, 'name'));
  return document.serialize();
};

const removalDevice = (value: string | null): RemovalDisk['device'] =>
  value === 'cdrom' || value === 'floppy' || value === 'lun' ? value : 'disk';

/**
 * `LibvirtMachineProvisioningPort` on the host registry's call pool. A create
 * makes every volume, then defines the domain in one pooled lifecycle call
 * with a deadline long enough for a full copy; a removal undefines first and
 * deletes the asked volumes after, so a failed delete never leaves a machine
 * pointing at a missing disk.
 */
@Injectable()
export class LibvirtMachineProvisioningService implements LibvirtMachineProvisioningPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  capabilities(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<ProvisioningCapabilities> {
    return this.registry.call(
      hostId,
      { procedure: 'connectGetDomainCapabilities', kind: 'read', signal },
      (client, callSignal) => this.readCapabilities(hostId, client, callSignal),
    );
  }

  async domainXml(
    hostId: HostId,
    blueprint: MachineBlueprint,
    signal?: AbortSignal,
  ): Promise<string> {
    assertBlueprint(blueprint);
    return this.registry.call(
      hostId,
      { procedure: 'connectGetDomainCapabilities', kind: 'read', signal },
      async (client, callSignal) => {
        const host = await this.blueprintHost(
          hostId,
          client,
          blueprint,
          callSignal,
        );
        return indentXml(
          this.finishXml(hostId, blueprintDomainXml(blueprint, host)),
        );
      },
    );
  }

  async create(
    hostId: HostId,
    blueprint: MachineBlueprint,
    xml: string | null,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }> {
    assertBlueprint(blueprint);
    const copies = blueprint.disks.some(
      (disk) => disk.kind === 'clone' && disk.mode === 'copy',
    );
    return this.registry.call(
      hostId,
      {
        procedure: 'domainDefineXmlFlags',
        kind: 'lifecycle',
        signal,
        deadlineMs: copies ? COPY_DEADLINE_MS : CREATE_DEADLINE_MS,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        await this.assertNameFree(client, blueprint.name, callSignal);
        const host = await this.blueprintHost(
          hostId,
          client,
          blueprint,
          callSignal,
        );
        const domainXml =
          xml === null
            ? this.finishXml(hostId, blueprintDomainXml(blueprint, host))
            : withIdentity(xml, blueprint);
        const created: NonnullStorageVol[] = [];
        try {
          for (const disk of blueprint.disks) {
            if (disk.kind === 'existing') continue;
            created.push(await this.createVolume(client, disk, callSignal));
          }
          const { dom } = await client.domainDefineXmlFlags(
            { xml: domainXml, flags: DomainDefineFlags.VALIDATE },
            options,
          );
          return { uuid: formatUuid(dom.uuid) };
        } catch (error) {
          await this.deleteCreated(hostId, client, created);
          throw error;
        }
      },
    );
  }

  removalDisks(ref: MachineRef, signal?: AbortSignal): Promise<RemovalDisk[]> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      async (client, callSignal) => {
        const { xml } = await client.domainGetXmlDesc(
          {
            dom: domainHandle(uuidBytes(ref.uuid)),
            flags: DomainXMLFlags.INACTIVE,
          },
          { signal: callSignal },
        );
        const devices = firstChild(parseXml(xml, 'domain').root, 'devices');
        const slow = slowCalls();
        return mapWithConcurrency(
          devices ? childElements(devices, 'disk') : [],
          READ_CONCURRENCY,
          async (disk): Promise<RemovalDisk> => {
            const target = firstChild(disk, 'target');
            const location = diskLocation(disk);
            return {
              target: (target && attribute(target, 'dev')) ?? '',
              device: removalDevice(attribute(disk, 'device')),
              source:
                location &&
                (location.kind === 'path'
                  ? location.path
                  : `${location.pool}/${location.volume}`),
              volume: location
                ? await this.resolveVolume(client, location, slow, callSignal)
                : null,
            };
          },
        );
      },
    );
  }

  remove(
    ref: MachineRef,
    { volumes, forceOff }: { volumes: BlueprintVolumeRef[]; forceOff: boolean },
    signal?: AbortSignal,
  ): Promise<RemovalReport> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainUndefineFlags', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const dom = await this.lookup(client, ref, callSignal);
        const { active } = await client.domainIsActive({ dom }, options);
        const { persistent } = await client.domainIsPersistent(
          { dom },
          options,
        );
        if (active) {
          if (!forceOff) {
            throw new LibvirtAdapterError(
              'InvalidState',
              'Turn the machine off before deleting it.',
              'machine_running',
            );
          }
          await client.domainDestroyFlags({ dom, flags: 0 }, options);
        }
        if (persistent) {
          await this.undefine(client, dom, volumes.length > 0, callSignal);
        }
        return this.deleteVolumes(ref.hostId, client, volumes, callSignal);
      },
    );
  }

  private async readCapabilities(
    hostId: HostId,
    client: LibvirtClient,
    signal: AbortSignal,
  ): Promise<ProvisioningCapabilities> {
    const options = { signal };
    const kvm = this.connectedState(hostId).info.kvm;
    const { capabilities } = await client.connectGetCapabilities(options);
    const arch = hostArch(capabilities);
    const virtType = kvm ? 'kvm' : 'qemu';
    const [domain, node] = await Promise.all([
      client.connectGetDomainCapabilities(
        {
          emulatorbin: null,
          arch,
          machine: arch === 'x86_64' ? 'q35' : null,
          virttype: virtType,
          flags: 0,
        },
        options,
      ),
      client.nodeGetInfo(options),
    ]);
    const { root } = parseXml(domain.capabilities, 'domainCapabilities');
    const os = firstChild(root, 'os');
    const loader = os ? firstChild(os, 'loader') : null;
    const devices = firstChild(root, 'devices');
    const device = (name: string) =>
      devices ? firstChild(devices, name) : null;
    const disk = device('disk');
    const video = device('video');
    const sound = device('sound');
    const cpu = firstChild(root, 'cpu');
    const vcpu = firstChild(root, 'vcpu');
    const firmwares = enumValues(os, 'firmware');
    const buses = enumValues(disk, 'bus');
    const models = enumValues(video, 'modelType');
    const modes = cpu
      ? childElements(cpu, 'mode')
          .filter(supported)
          .map((mode) => attribute(mode, 'name'))
      : [];
    return {
      arch,
      machineType: textOf(firstChild(root, 'machine')),
      virtType,
      cpuCount: node.cpus,
      memoryMib: Math.floor(Number(node.memory) / 1024),
      maxVcpus: vcpu ? integerOf(attribute(vcpu, 'max')) : null,
      firmware: {
        uefi: firmwares.includes('efi'),
        secureBoot:
          firmwares.includes('efi') &&
          enumValues(loader, 'secure').includes('yes'),
      },
      tpm: supported(device('tpm')),
      diskBuses: diskBuses.filter(
        (bus) => buses.length === 0 || buses.includes(bus),
      ),
      videoModels: videoModels.filter(
        (model) => models.length === 0 || models.includes(model),
      ),
      cpuModes: kvm
        ? cpuModes.filter((mode) => modes.length === 0 || modes.includes(mode))
        : [],
      // Older daemons do not report sound; every QEMU build has an emulated card.
      sound: sound === null || supported(sound),
    };
  }

  private connectedState(hostId: HostId) {
    const { state } = this.registry.connection(hostId);
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    return state;
  }

  /** Adds the console's VNC socket, tablet and clipboard channel, as the console setup would. */
  private finishXml(hostId: HostId, xml: string): string {
    const { info } = this.connectedState(hostId);
    return editConsoleXml(xml, {
      libvirtVersion: info.libvirtVersion,
      qemuVersion: info.qemuVersion,
    }).xml;
  }

  private async blueprintHost(
    hostId: HostId,
    client: LibvirtClient,
    blueprint: MachineBlueprint,
    signal: AbortSignal,
  ): Promise<BlueprintHost> {
    const capabilities = await this.readCapabilities(hostId, client, signal);
    if (blueprint.firmware !== 'bios' && !capabilities.firmware.uefi) {
      throw unsupported('The host has no UEFI firmware.');
    }
    if (
      blueprint.firmware === 'uefi-secure' &&
      !capabilities.firmware.secureBoot
    ) {
      throw unsupported('The host has no Secure Boot firmware.');
    }
    if (blueprint.tpm && !capabilities.tpm) {
      throw unsupported('The host cannot emulate a TPM.');
    }
    const poolUuids = new Set<string>([
      ...blueprint.disks.map((disk) => disk.poolUuid),
      ...(blueprint.cdrom ? [blueprint.cdrom.poolUuid] : []),
    ]);
    const poolNames = new Map<string, string>();
    for (const uuid of poolUuids) {
      poolNames.set(uuid, (await this.pool(client, uuid, signal)).name);
    }
    const volumeFormats = new Map<string, BlueprintDiskFormat | 'iso'>();
    const used = [
      ...blueprint.disks.filter((disk) => disk.kind === 'existing'),
      ...(blueprint.cdrom ? [blueprint.cdrom] : []),
    ];
    for (const ref of used) {
      const vol = await this.volume(client, ref, signal);
      const { xml } = await client.storageVolGetXmlDesc(
        { vol, flags: 0 },
        { signal },
      );
      const format = volumeFacts(xml).format;
      volumeFormats.set(
        `${ref.poolUuid}/${ref.volume}`,
        format === 'raw' || format === 'iso' ? format : 'qcow2',
      );
    }
    return {
      arch: capabilities.arch,
      machineType: capabilities.machineType,
      virtType: capabilities.virtType,
      poolNames,
      volumeFormats,
    };
  }

  private async assertNameFree(
    client: LibvirtClient,
    name: string,
    signal: AbortSignal,
  ) {
    try {
      await client.domainLookupByName({ name }, { signal });
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return;
      throw error;
    }
    throw new LibvirtAdapterError(
      'InvalidState',
      'The host already has a machine with this name.',
      'machine_exists',
    );
  }

  private async createVolume(
    client: LibvirtClient,
    disk: Exclude<MachineBlueprint['disks'][number], { kind: 'existing' }>,
    signal: AbortSignal,
  ): Promise<NonnullStorageVol> {
    const options = { signal };
    const pool = await this.pool(client, disk.poolUuid, signal);
    await this.assertVolumeFree(client, pool, disk.volume, signal);
    if (disk.kind === 'new') {
      const { vol } = await client.storageVolCreateXml(
        {
          pool,
          xml: newVolumeXml(disk.volume, disk.sizeBytes, disk.format),
          flags: 0,
        },
        options,
      );
      return vol;
    }
    const source = await this.volume(client, disk.from, signal);
    const facts = volumeFacts(
      (await client.storageVolGetXmlDesc({ vol: source, flags: 0 }, options))
        .xml,
    );
    const size = Math.max(disk.sizeBytes ?? 0, facts.capacityBytes ?? 0);
    if (size < 1) throw unsupported('The source volume has no size.');
    if (disk.mode === 'linked') {
      if (!facts.path) throw unsupported('The source volume has no path.');
      const { vol } = await client.storageVolCreateXml(
        {
          pool,
          xml: linkedVolumeXml(disk.volume, size, {
            path: facts.path,
            format: facts.format ?? 'raw',
          }),
          flags: 0,
        },
        options,
      );
      return vol;
    }
    const { vol } = await client.storageVolCreateXmlFrom(
      {
        pool,
        xml: copiedVolumeXml(disk.volume, size),
        clonevol: source,
        flags: 0,
      },
      options,
    );
    return vol;
  }

  private async assertVolumeFree(
    client: LibvirtClient,
    pool: NonnullStoragePool,
    name: string,
    signal: AbortSignal,
  ) {
    try {
      await client.storageVolLookupByName({ pool, name }, { signal });
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return;
      throw error;
    }
    throw new LibvirtAdapterError(
      'InvalidState',
      `The pool already has a volume named ${name}.`,
      'volume_exists',
    );
  }

  /** Best effort: a create that failed takes back the volumes it made. */
  private async deleteCreated(
    hostId: HostId,
    client: LibvirtClient,
    created: readonly NonnullStorageVol[],
  ) {
    for (const vol of created) {
      try {
        await client.storageVolDelete({ vol, flags: 0 });
      } catch (rollback) {
        logger.warn(
          `Could not delete volume ${vol.name} on host ${hostId} after a failed create: ${rawErrorDetail(rollback)}`,
        );
      }
    }
  }

  private async undefine(
    client: LibvirtClient,
    dom: NonnullDomain,
    withState: boolean,
    signal: AbortSignal,
  ) {
    const flags = DomainUndefineFlagsValues;
    const base =
      flags.MANAGED_SAVE |
      flags.SNAPSHOTS_METADATA |
      flags.CHECKPOINTS_METADATA |
      (withState ? flags.NVRAM : flags.KEEP_NVRAM);
    let tpm = 0;
    if (client.libVersion >= TPM_UNDEFINE_SINCE) {
      tpm = withState ? flags.TPM : flags.KEEP_TPM;
    }
    await client.domainUndefineFlags({ dom, flags: base | tpm }, { signal });
  }

  private async deleteVolumes(
    hostId: HostId,
    client: LibvirtClient,
    volumes: readonly BlueprintVolumeRef[],
    signal: AbortSignal,
  ): Promise<RemovalReport> {
    const report: RemovalReport = { deleted: [], failed: [] };
    for (const ref of volumes) {
      try {
        const vol = await this.volume(client, ref, signal);
        await client.storageVolDelete({ vol, flags: 0 }, { signal });
        report.deleted.push(ref);
      } catch (error) {
        logger.warn(
          `Could not delete volume ${ref.volume} on host ${hostId}: ${rawErrorDetail(error)}`,
        );
        report.failed.push({
          ...ref,
          reason: new LibvirtAdapterError(libvirtErrorKind(error)).message,
        });
      }
    }
    return report;
  }

  private async resolveVolume(
    client: LibvirtClient,
    location: DiskLocation,
    slow: ReturnType<typeof slowCalls>,
    signal: AbortSignal,
  ): Promise<RemovalDisk['volume']> {
    const options = { signal };
    try {
      let vol: NonnullStorageVol;
      if (location.kind === 'path') {
        ({ vol } = await client.storageVolLookupByPath(
          { path: location.path },
          options,
        ));
      } else {
        const { pool } = await client.storagePoolLookupByName(
          { name: location.pool },
          options,
        );
        ({ vol } = await client.storageVolLookupByName(
          { pool, name: location.volume },
          options,
        ));
      }
      const [{ pool }, info, path] = await together([
        client.storagePoolLookupByVolume({ vol }, options),
        slow(() => client.storageVolGetInfo({ vol }, options)),
        client.storageVolGetPath({ vol }, options),
      ]);
      return {
        poolUuid: formatUuid(pool.uuid),
        poolName: pool.name,
        name: vol.name,
        capacityBytes: Number(info.capacity),
        path: path.name,
      };
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return null;
      throw error;
    }
  }

  private async lookup(
    client: LibvirtClient,
    ref: MachineRef,
    signal: AbortSignal,
  ): Promise<NonnullDomain> {
    const uuid = parseUuid(ref.uuid);
    if (!uuid) throw new LibvirtAdapterError('NotFound');
    return (await client.domainLookupByUuid({ uuid }, { signal })).dom;
  }

  private async pool(
    client: LibvirtClient,
    poolUuid: string,
    signal: AbortSignal,
  ): Promise<NonnullStoragePool> {
    const uuid = parseUuid(poolUuid);
    if (!uuid) throw new LibvirtAdapterError('NotFound');
    return (await client.storagePoolLookupByUuid({ uuid }, { signal })).pool;
  }

  private async volume(
    client: LibvirtClient,
    ref: BlueprintVolumeRef,
    signal: AbortSignal,
  ): Promise<NonnullStorageVol> {
    const pool = await this.pool(client, ref.poolUuid, signal);
    return (
      await client.storageVolLookupByName(
        { pool, name: ref.volume },
        { signal },
      )
    ).vol;
  }
}
