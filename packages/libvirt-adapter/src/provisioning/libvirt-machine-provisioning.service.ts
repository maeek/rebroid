import {
  DomainDefineFlags,
  DomainUndefineFlagsValues,
  DomainXMLFlags,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullStoragePool,
  type NonnullStorageVol,
} from '@rebroid/libvirt-rpc';
import type { Element } from '@xmldom/xmldom';
import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import type { HostCalls, SlowCall } from '../connection/host-call';
import { editConsoleXml } from '../console/console-setup-xml';
import {
  isRejection,
  libvirtErrorKind,
  mapLibvirtError,
  rawErrorDetail,
} from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  isMachineUuid,
  type HostId,
  type HostState,
  type MachineRef,
} from '../contracts/libvirt-host';
import {
  IMPORT_DEADLINE_MS,
  type ImportPlan,
  type ImportRequest,
} from '../contracts/libvirt-machine-import';
import {
  copiesDisk,
  createDeadlineMs,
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
import {
  isExistingObjectName,
  VOLUME_NAME_PATTERN,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import { assertQemuMachine, parseImport } from '../import/import-file';
import { readImportHost } from '../import/import-host';
import { planImport } from '../import/import-plan';
import { domainHandle } from '../inventory/handles';
import { readDomainXml } from '../inventory/domain-xml';
import { READ_CONCURRENCY, findMachine } from '../inventory/read-calls';
import { formatUuid, subjectOf, uuidBytes } from '../inventory/uuid';
import {
  assertImageStaysInPools,
  isRawFormat,
  volumeFacts,
} from '../storage/disk-image';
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
import { integerOf } from '../xml/xml-quantities';
import {
  blueprintDomainXml,
  indentXml,
  copiedVolumeXml,
  linkedVolumeXml,
  newVolumeXml,
  type BlueprintHost,
} from './blueprint-xml';

const logger = adapterLogger('LibvirtMachineProvisioning');

/** libvirt 8.9 added the TPM undefine flags; older daemons refuse unknown flags. */
const TPM_UNDEFINE_SINCE = 8_009_000;
/** For all the volumes a removal deletes together. */
const VOLUMES_DEADLINE_MS = 10 * 60_000;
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
    const named =
      disk.kind === 'existing'
        ? isExistingObjectName(disk.volume)
        : VOLUME_NAME_PATTERN.test(disk.volume) && !disk.volume.includes('..');
    if (!named) {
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

/** The definition of a request that a host can be asked about. */
const importable = ({ xml, name, uuid }: ImportRequest): XmlDocument => {
  if (!MACHINE_NAME_PATTERN.test(name)) {
    throw unsupported('The machine name is not valid.');
  }
  if (!isMachineUuid(uuid)) throw unsupported('The UUID is not valid.');
  const document = parseImport(xml);
  assertQemuMachine(document.root);
  return document;
};

const removalDevice = (value: string | null): RemovalDisk['device'] =>
  value === 'cdrom' || value === 'floppy' || value === 'lun' ? value : 'disk';

/**
 * `LibvirtMachineProvisioningPort` on the host's lanes. A create makes every
 * volume, then defines the domain, in one call with a deadline long enough for
 * a full copy. A removal is several calls, so that turning the machine off
 * does not wait behind the change it is meant to end; it undefines first and
 * deletes the asked volumes after, so a failed delete never leaves a machine
 * pointing at a missing disk.
 */
export class LibvirtMachineProvisioningService implements LibvirtMachineProvisioningPort {
  constructor(
    private readonly host: HostCalls,
    private readonly hostState: () => HostState,
  ) {}

  capabilities(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<ProvisioningCapabilities> {
    return this.host.call(
      { procedure: 'connectGetDomainCapabilities', lane: 'read', signal },
      (client, callSignal) => this.readCapabilities(hostId, client, callSignal),
    );
  }

  async domainXml(
    hostId: HostId,
    blueprint: MachineBlueprint,
    signal?: AbortSignal,
  ): Promise<string> {
    assertBlueprint(blueprint);
    return this.host.call(
      {
        procedure: 'connectGetDomainCapabilities',
        lane: 'read',
        subject: blueprint.uuid,
        signal,
      },
      async (client, callSignal, slow) => {
        const host = await this.blueprintHost(
          hostId,
          client,
          blueprint,
          slow,
          callSignal,
        );
        return indentXml(this.finishXml(blueprintDomainXml(blueprint, host)));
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
    return this.host.call(
      {
        procedure: 'domainDefineXmlFlags',
        lane: copiesDisk(blueprint) ? 'long' : 'change',
        subject: blueprint.uuid,
        signal,
        deadlineMs: createDeadlineMs(blueprint),
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        await this.assertNameFree(client, blueprint.name, callSignal);
        const host = await this.blueprintHost(
          hostId,
          client,
          blueprint,
          (call) => call(client, callSignal),
          callSignal,
        );
        const definition =
          xml === null
            ? this.finishXml(blueprintDomainXml(blueprint, host))
            : withIdentity(xml, blueprint);
        const created: NonnullStorageVol[] = [];
        try {
          for (const disk of blueprint.disks) {
            if (disk.kind === 'existing') continue;
            created.push(await this.createVolume(client, disk, callSignal));
          }
          const { dom } = await client.domainDefineXmlFlags(
            { xml: definition, flags: DomainDefineFlags.VALIDATE },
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

  async planImport(
    hostId: HostId,
    request: ImportRequest,
    signal?: AbortSignal,
  ): Promise<ImportPlan> {
    const document = importable(request);
    return this.host.call(
      { procedure: 'connectGetDomainCapabilities', lane: 'read', signal },
      (client, callSignal, slow) =>
        this.importPlan(client, document, request, slow, callSignal),
    );
  }

  async importMachine(
    hostId: HostId,
    request: ImportRequest,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }> {
    const document = importable(request);
    return this.host.call(
      {
        procedure: 'domainDefineXmlFlags',
        lane: 'change',
        subject: subjectOf(request.uuid),
        signal,
        deadlineMs: IMPORT_DEADLINE_MS,
      },
      async (client, callSignal) => {
        const { xml } = await this.importPlan(
          client,
          document,
          request,
          (call) => call(client, callSignal),
          callSignal,
        );
        // Last, because libvirt changes the machine that has the UUID instead of refusing.
        await this.assertNameFree(client, request.name, callSignal);
        await this.assertUuidFree(client, request.uuid, callSignal);
        try {
          const { dom } = await client.domainDefineXmlFlags(
            { xml, flags: DomainDefineFlags.VALIDATE },
            { signal: callSignal },
          );
          return { uuid: formatUuid(dom.uuid) };
        } catch (error) {
          if (!isRejection(error)) throw error;
          // The message can quote the file, which may hold passwords.
          logger.warn(
            `Host ${hostId} refused an imported definition: ${error instanceof LibvirtError ? error.code : 'invalid'}`,
          );
          throw new LibvirtAdapterError(
            'Unsupported',
            undefined,
            'import_refused',
          );
        }
      },
    );
  }

  async removalDisks(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<RemovalDisk[]> {
    return this.host.call(
      {
        procedure: 'domainGetXmlDesc',
        lane: 'read',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal, slow) => {
        const xml = await readDomainXml(
          client,
          {
            dom: domainHandle(uuidBytes(ref.uuid)),
            flags: DomainXMLFlags.INACTIVE,
          },
          callSignal,
        );
        const devices = firstChild(parseXml(xml, 'domain').root, 'devices');
        return pLimit(READ_CONCURRENCY).map(
          devices ? childElements(devices, 'disk') : [],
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
                ? await slow((on, slowSignal) =>
                    this.resolveVolume(on, location, slowSignal),
                  )
                : null,
            };
          },
        );
      },
    );
  }

  async remove(
    ref: MachineRef,
    { volumes, forceOff }: { volumes: BlueprintVolumeRef[]; forceOff: boolean },
    signal?: AbortSignal,
  ): Promise<RemovalReport> {
    const uuid = uuidBytes(ref.uuid);
    const subject = subjectOf(ref.uuid);
    const { dom, running, persistent } = await this.host.call(
      { procedure: 'domainLookupByUuid', lane: 'read', signal },
      (client, callSignal) => findMachine(client, uuid, callSignal),
    );
    if (running) {
      if (!forceOff) {
        throw new LibvirtAdapterError(
          'InvalidState',
          'Turn the machine off before deleting it.',
          'machine_running',
        );
      }
      await this.host.call(
        { procedure: 'domainDestroyFlags', lane: 'power', subject, signal },
        (client, callSignal) =>
          client.domainDestroyFlags({ dom, flags: 0 }, { signal: callSignal }),
      );
    }
    if (persistent) {
      await this.host.call(
        { procedure: 'domainUndefineFlags', lane: 'change', subject, signal },
        (client, callSignal) =>
          this.undefine(client, dom, volumes.length > 0, callSignal),
      );
    }
    return this.deleteVolumes(ref.hostId, volumes, signal);
  }

  private async importPlan(
    client: LibvirtClient,
    document: XmlDocument,
    request: ImportRequest,
    slow: SlowCall,
    signal: AbortSignal,
  ): Promise<ImportPlan> {
    const { info } = this.connectedState();
    const host = await readImportHost(
      client,
      document,
      { info, uuid: request.uuid },
      slow,
      signal,
    );
    return planImport(document, request, host);
  }

  private async readCapabilities(
    hostId: HostId,
    client: LibvirtClient,
    signal: AbortSignal,
  ): Promise<ProvisioningCapabilities> {
    const options = { signal };
    const kvm = this.connectedState().info.kvm;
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

  private connectedState() {
    const state = this.hostState();
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    return state;
  }

  /** Adds the console's VNC socket, tablet and clipboard channel, as the console setup would. */
  private finishXml(xml: string): string {
    const { info } = this.connectedState();
    return editConsoleXml(xml, {
      libvirtVersion: info.libvirtVersion,
      qemuVersion: info.qemuVersion,
    }).xml;
  }

  private async blueprintHost(
    hostId: HostId,
    client: LibvirtClient,
    blueprint: MachineBlueprint,
    slow: SlowCall,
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
      const { name } = await slow((on, slowSignal) =>
        this.pool(on, uuid, slowSignal),
      );
      poolNames.set(uuid, name);
    }
    const volumeFormats = new Map<string, BlueprintDiskFormat>();
    for (const disk of blueprint.disks) {
      if (disk.kind !== 'existing') continue;
      const format = await slow(async (on, slowSignal) => {
        const vol = await this.volume(on, disk, slowSignal);
        const { xml } = await on.storageVolGetXmlDesc(
          { vol, flags: 0 },
          { signal: slowSignal },
        );
        const facts = volumeFacts(xml);
        await assertImageStaysInPools(on, vol, facts.format, slowSignal);
        return facts.format;
      });
      volumeFormats.set(
        `${disk.poolUuid}/${disk.volume}`,
        isRawFormat(format) ? 'raw' : 'qcow2',
      );
    }
    if (blueprint.cdrom) {
      const { cdrom } = blueprint;
      // A CD drive reads its image as raw. The lookup only finds out whether it is there.
      await slow((on, slowSignal) => this.volume(on, cdrom, slowSignal));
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

  private async assertUuidFree(
    client: LibvirtClient,
    uuid: string,
    signal: AbortSignal,
  ) {
    try {
      await client.domainLookupByUuid({ uuid: uuidBytes(uuid) }, { signal });
    } catch (error) {
      if (libvirtErrorKind(error) === 'NotFound') return;
      throw error;
    }
    throw new LibvirtAdapterError(
      'InvalidState',
      'The host already has a machine with this UUID.',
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
    await assertImageStaysInPools(client, source, facts.format, signal);
    const size = Math.max(disk.sizeBytes ?? 0, facts.capacityBytes ?? 0);
    if (size < 1) throw unsupported('The source volume has no size.');
    if (disk.mode === 'linked') {
      if (!facts.path) throw unsupported('The source volume has no path.');
      const { vol } = await client.storageVolCreateXml(
        {
          pool,
          xml: linkedVolumeXml(disk.volume, size, {
            path: facts.path,
            format: facts.format,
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
    volumes: readonly BlueprintVolumeRef[],
    signal: AbortSignal | undefined,
  ): Promise<RemovalReport> {
    const report: RemovalReport = { deleted: [], failed: [] };
    const until = performance.now() + VOLUMES_DEADLINE_MS;
    for (const ref of volumes) {
      try {
        await this.host.call(
          {
            procedure: 'storageVolDelete',
            lane: 'long',
            subject: subjectOf(ref.poolUuid),
            signal,
            deadlineMs: Math.max(0, until - performance.now()),
          },
          async (client, callSignal) => {
            const vol = await this.volume(client, ref, callSignal);
            await client.storageVolDelete(
              { vol, flags: 0 },
              { signal: callSignal },
            );
          },
        );
        report.deleted.push(ref);
      } catch (error) {
        signal?.throwIfAborted();
        logger.warn(
          `Could not delete volume ${ref.volume} on host ${hostId}: ${rawErrorDetail(error)}`,
        );
        report.failed.push({ ...ref, reason: mapLibvirtError(error).message });
      }
    }
    return report;
  }

  private async resolveVolume(
    client: LibvirtClient,
    location: DiskLocation,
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
      const { pool } = await client.storagePoolLookupByVolume({ vol }, options);
      const info = await client.storageVolGetInfo({ vol }, options);
      const path = await client.storageVolGetPath({ vol }, options);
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

  private async pool(
    client: LibvirtClient,
    poolUuid: string,
    signal: AbortSignal,
  ): Promise<NonnullStoragePool> {
    const uuid = uuidBytes(poolUuid);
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
