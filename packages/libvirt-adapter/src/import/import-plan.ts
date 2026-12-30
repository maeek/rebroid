import type { Element } from '@xmldom/xmldom';
import { posix } from 'node:path';
import { editConsoleXml } from '../console/console-setup-xml';
import type {
  ImportChange,
  ImportDisk,
  ImportInterface,
  ImportPlan,
  ImportPresence,
  ImportReach,
  ImportRequest,
  ImportWarning,
} from '../contracts/libvirt-machine-import';
import { readMachineXml } from '../inventory/machine-xml';
import {
  attribute,
  childElements,
  firstChild,
  insertElementAfter,
  parseXml,
  removeAttribute,
  removeElement,
  textOf,
  type XmlDocument,
} from '../xml/xml-document';
import {
  hostDeviceKey,
  reachingParts,
  type ReachContext,
} from './harmless-parts';
import { imageOf, imagesOf, volumeKey } from './import-disks';
import { macElements, macOf } from './import-file';
import type { ImportHost } from './import-host';
import { hostMachineType } from './machine-type';

/** The first of these that the host has takes the place of a graphics card that it lacks. */
const usualVideoModels = ['virtio', 'vga', 'bochs', 'cirrus'];

const unchecked = { presence: 'unchecked', name: null } as const;

/** One definition on its way to a host. Every edit says what it changed. */
class ImportDraft {
  readonly changes: ImportChange[] = [];
  readonly warnings: ImportWarning[] = [];

  constructor(
    private readonly document: XmlDocument,
    private readonly host: ImportHost,
  ) {}

  private get root() {
    return this.document.root;
  }

  private changed(
    code: ImportChange['code'],
    from: string | null = null,
    to: string | null = null,
  ) {
    this.changes.push({ code, from, to });
  }

  private warn(
    code: ImportWarning['code'],
    value: string | null = null,
    limit: string | null = null,
  ) {
    this.warnings.push({ code, value, limit });
  }

  private devices(name: string): Element[] {
    const devices = firstChild(this.root, 'devices');
    return devices ? childElements(devices, name) : [];
  }

  private setText(name: string, text: string, after: Element | null) {
    const existing = firstChild(this.root, name);
    const element = this.document.createTextElement(name, text);
    insertElementAfter(this.root, element, existing ?? after);
    if (existing) removeElement(existing);
  }

  identify({ name, uuid, replaceMacs }: ImportRequest) {
    this.setText('name', name, null);
    const former = textOf(firstChild(this.root, 'uuid'))?.toLowerCase() ?? null;
    if (former !== uuid) {
      this.setText('uuid', uuid, firstChild(this.root, 'name'));
      this.renameInSystemInformation(uuid);
      if (former) this.changed('uuid', former, uuid);
    }
    const taken = new Set(replaceMacs);
    for (const element of macElements(this.root)) {
      const mac = macOf(element);
      if (mac === null || !taken.has(mac)) continue;
      removeElement(element);
      this.changed('mac', mac);
    }
  }

  /** libvirt refuses a machine whose BIOS information has another UUID than the machine. */
  private renameInSystemInformation(uuid: string) {
    for (const info of childElements(this.root, 'sysinfo')) {
      const system = firstChild(info, 'system');
      for (const entry of system ? childElements(system, 'entry') : []) {
        if (attribute(entry, 'name') === 'uuid') entry.textContent = uuid;
      }
    }
  }

  fitProcessor() {
    const { host, root } = this;
    if (host.kvm) return;
    this.warn('no_kvm');
    if (attribute(root, 'type') !== 'kvm') return;
    root.setAttribute('type', 'qemu');
    this.changed('accelerator', 'kvm', 'qemu');
    const cpu = firstChild(root, 'cpu');
    if (!cpu || (attribute(cpu, 'mode') ?? 'custom') === 'custom') return;
    // Only the processor of the host itself needs KVM. The number of cores and their layout stay.
    for (const name of ['mode', 'check', 'migratable', 'match']) {
      removeAttribute(cpu, name);
    }
    for (const child of childElements(cpu)) {
      if (!['topology', 'numa'].includes(child.nodeName)) removeElement(child);
    }
  }

  fitMachineType() {
    const type = this.machineTypeElement();
    const wanted = type && attribute(type, 'machine');
    if (!type || !wanted || this.host.machineTypes.length === 0) return;
    const { name, isListed } = hostMachineType(this.host.machineTypes, wanted);
    if (!isListed) this.warn('machine_type', wanted);
    if (!name || name === wanted) return;
    type.setAttribute('machine', name);
    this.changed('machine_type', wanted, name);
  }

  private machineTypeElement() {
    const os = firstChild(this.root, 'os');
    return os && firstChild(os, 'type');
  }

  fitEmulator() {
    const devices = firstChild(this.root, 'devices');
    const emulator = devices && firstChild(devices, 'emulator');
    const path = textOf(emulator);
    if (!emulator || !path || this.host.emulators.includes(path)) return;
    removeElement(emulator);
    this.changed('emulator', path, this.host.emulators[0] ?? null);
  }

  /** `keepsUuid`: the machine is the one the file was made from, so its firmware variables are its own. */
  fitFirmware(keepsUuid: boolean) {
    const os = firstChild(this.root, 'os');
    if (!os) return;
    const isLoaderKept = this.fitLoader(os);
    const nvram = firstChild(os, 'nvram');
    if (!nvram) return;
    const source = firstChild(nvram, 'source');
    const path = source ? null : textOf(nvram);
    const { usedNvram } = this.host;
    const isOwn = path !== null && usedNvram !== null && !usedNvram.has(path);
    if (isLoaderKept && !source && (path === null || (keepsUuid && isOwn))) {
      return;
    }
    if (isLoaderKept && !source && attribute(nvram, 'template') !== null) {
      // libvirt copies the template to a file that it names itself.
      nvram.textContent = '';
    } else {
      removeElement(nvram);
    }
    if (path || source) this.changed('nvram', path);
  }

  /** Returns whether the machine still has the loader that the file names. */
  private fitLoader(os: Element): boolean {
    const loader = firstChild(os, 'loader');
    const path = textOf(loader);
    const { loaders } = this.host;
    const isUefi = loader !== null && attribute(loader, 'type') === 'pflash';
    if (!loader || !path || !isUefi) return true;
    if (loaders.length === 0 || loaders.includes(path)) return true;
    const secure = attribute(loader, 'secure') === 'yes' ? 'yes' : 'no';
    removeElement(loader);
    os.setAttribute('firmware', 'efi');
    if (!firstChild(os, 'firmware')) {
      const firmware = this.document.createElement('firmware');
      for (const name of ['secure-boot', 'enrolled-keys']) {
        firmware.appendChild(
          this.document.createElement('feature', { enabled: secure, name }),
        );
      }
      insertElementAfter(os, firmware, firstChild(os, 'type'));
    }
    this.changed('loader', path);
    return false;
  }

  fitScreen() {
    this.fitVideo();
    const { graphics } = this.host;
    if (graphics.length > 0 && !graphics.includes('spice')) this.dropSpice();
  }

  private fitVideo() {
    const offered = this.host.videoModels;
    if (offered.length === 0) return;
    const replacement = usualVideoModels.find((name) => offered.includes(name));
    for (const video of this.devices('video')) {
      const model = firstChild(video, 'model');
      const type = model && attribute(model, 'type');
      if (!model || !type || !replacement) continue;
      if (type === 'none' || offered.includes(type)) continue;
      const primary = attribute(model, 'primary');
      insertElementAfter(
        video,
        this.document.createElement('model', {
          type: replacement,
          heads: '1',
          ...(primary && { primary }),
        }),
        model,
      );
      removeElement(model);
      this.changed('video', type, replacement);
    }
  }

  private dropSpice() {
    const isSpice = (element: Element) =>
      ['spice', 'spicevmc', 'spiceport'].includes(
        attribute(element, 'type') ?? '',
      );
    const parts = ['graphics', 'channel', 'redirdev', 'smartcard']
      .flatMap((name) => this.devices(name))
      .filter(isSpice);
    parts.forEach(removeElement);
    const sounds = this.devices('audio').filter(isSpice);
    for (const audio of sounds) {
      audio.setAttribute('type', 'none');
      childElements(audio).forEach(removeElement);
    }
    if (parts.length + sounds.length > 0) this.changed('spice');
  }

  /** Makes the screen Rebroid's console. Returns the finished definition. */
  setUpConsole(): string {
    let hadPath = false;
    // A path in the file is that of the run it was read from, or of another host.
    for (const graphics of this.devices('graphics')) {
      if (attribute(graphics, 'type') !== 'vnc') continue;
      for (const element of [graphics, ...childElements(graphics, 'listen')]) {
        hadPath ||= element.hasAttribute('socket');
        removeAttribute(element, 'socket');
      }
    }
    const { xml, changed } = editConsoleXml(
      this.document.serialize(),
      this.host,
    );
    if (changed || hadPath) this.changed('console');
    return xml;
  }

  /** Warns about what stays although this host may not run it. */
  compare() {
    const { host, root } = this;
    const facts = readMachineXml(this.document.serialize());
    const most = Math.min(host.cpuCount, host.maxVcpus ?? host.cpuCount);
    if (facts.vcpus !== null && facts.vcpus > most) {
      this.warn('vcpus', String(facts.vcpus), String(most));
    }
    if (facts.memoryBytes !== null && facts.memoryBytes > host.memoryBytes) {
      this.warn('memory', String(facts.memoryBytes), String(host.memoryBytes));
    }
    if (facts.firmware.type === 'uefi' && !host.uefi) this.warn('uefi');
    else if (facts.firmware.secureBoot && !host.secureBoot) {
      this.warn('secure_boot');
    }
    const cpu = firstChild(root, 'cpu');
    const mode = cpu && attribute(cpu, 'mode');
    const model = textOf(cpu && firstChild(cpu, 'model'));
    if (mode && host.cpuModes.length > 0 && !host.cpuModes.includes(mode)) {
      this.warn('cpu_mode', mode);
    } else if (
      model &&
      (mode ?? 'custom') === 'custom' &&
      host.cpuModels.length > 0 &&
      !host.cpuModels.includes(model)
    ) {
      this.warn('cpu_model', model);
    }
    if (this.devices('tpm').length > 0) this.warn('tpm_state');
  }
}

const diskDevices = ['disk', 'cdrom', 'floppy', 'lun'] as const;

const readDisk = (
  element: Element,
  host: ImportHost,
): { disk: ImportDisk; reach: ImportReach[] } => {
  const target = firstChild(element, 'target');
  const device = attribute(element, 'device');
  const disk: ImportDisk = {
    target: (target && attribute(target, 'dev')) ?? '',
    device: diskDevices.find((name) => name === device) ?? 'disk',
    source: null,
    presence: 'found',
    volume: null,
  };
  const reach = (
    kind: ImportReach['kind'],
    value: string,
    on: ImportReach['device'] = null,
  ): ImportReach => ({ kind, part: 'devices/disk', value, device: on });

  const image = imageOf(element);
  if (!image) {
    const source = firstChild(element, 'source');
    if (!source) return { disk, reach: [] };
    const type = attribute(element, 'type') ?? 'file';
    const name = (key: string) => attribute(source, key);
    // An empty drive can have a source without a path.
    if (type === 'file' || type === 'block') return { disk, reach: [] };
    disk.presence = 'unchecked';
    if (type === 'dir') {
      disk.source = name('dir') ?? type;
      return { disk, reach: [reach('shared_folder', disk.source)] };
    }
    disk.source = [name('protocol') ?? type, name('name')]
      .filter(Boolean)
      .join(':');
    if (type === 'network') {
      return { disk, reach: [reach('network_disk', disk.source)] };
    }
    return {
      disk,
      reach: [
        type === 'nvme'
          ? reach('host_device', disk.source, unchecked)
          : reach('other', disk.source),
      ],
    };
  }

  disk.source = volumeKey(image);
  const volume = host.volumes.get(disk.source);
  if (volume) {
    const { pool, name, path } = volume;
    disk.volume = { pool, name, path };
  } else {
    disk.presence = absence(image, host);
  }
  const parts: ImportReach[] = [];
  if (disk.presence === 'unchecked' && image.kind === 'path') {
    parts.push(reach('host_file', image.path));
  }
  const unsafe = imagesOf(element).find(
    (used) => host.volumes.get(volumeKey(used))?.staysInPools === false,
  );
  if (unsafe) parts.push(reach('disk_chain', volumeKey(unsafe)));
  return { disk, reach: parts };
};

const isInPoolDirectory = (path: string, { poolDirectories }: ImportHost) =>
  poolDirectories.includes(posix.dirname(posix.normalize(path)));

/** Why a volume was not found: it is not there, or libvirt cannot say. */
const absence = (
  image: NonNullable<ReturnType<typeof imageOf>>,
  host: ImportHost,
): ImportPresence => {
  const isKnown =
    image.kind === 'volume'
      ? !host.silentPools.has(image.pool)
      : isInPoolDirectory(image.path, host);
  return isKnown ? 'missing' : 'unchecked';
};

const readCard = (element: Element, host: ImportHost): ImportInterface => {
  const source = firstChild(element, 'source');
  const type = attribute(element, 'type') ?? 'unknown';
  const mac = firstChild(element, 'mac');
  const model = firstChild(element, 'model');
  const named = (name: string) => source && attribute(source, name);
  const card = (
    attachment: ImportInterface['attachment'],
    presence: ImportPresence,
  ): ImportInterface => ({
    mac: mac && macOf(mac),
    model: model && attribute(model, 'type'),
    attachment,
    presence,
  });
  const onHost = (name: string): ImportPresence => {
    if (!host.hasNetworkDevice) return 'unchecked';
    return host.hasNetworkDevice(name) ? 'found' : 'missing';
  };
  const network = named('network');
  if (type === 'network' && network) {
    return card(
      { kind: 'network', network },
      host.networks.includes(network) ? 'found' : 'missing',
    );
  }
  const bridge = named('bridge');
  if (type === 'bridge' && bridge) {
    return card({ kind: 'bridge', bridge }, onHost(bridge));
  }
  const device = named('dev');
  if (type === 'direct' && device) {
    return card({ kind: 'direct', device }, onHost(device));
  }
  const key = type === 'hostdev' ? hostDeviceKey(element) : null;
  const presence = key ? host.devices.get(key)?.presence : undefined;
  return card(
    { kind: 'other', type },
    presence ?? (type === 'user' ? 'found' : 'unchecked'),
  );
};

/**
 * What a file becomes on a host. The definition stays as it is written, apart
 * from what would keep libvirt from taking it, its identity and its console.
 * Everything else that does not fit is reported and left alone.
 */
export const planImport = (
  document: XmlDocument,
  request: ImportRequest,
  host: ImportHost,
): ImportPlan => {
  const former = textOf(firstChild(document.root, 'uuid'))?.toLowerCase();
  const draft = new ImportDraft(document, host);
  draft.identify(request);
  draft.fitProcessor();
  draft.fitMachineType();
  draft.fitEmulator();
  draft.fitFirmware(former === undefined || former === request.uuid);
  draft.fitScreen();
  draft.compare();
  const xml = draft.setUpConsole();

  const { root } = parseXml(xml, 'domain');
  const devices = firstChild(root, 'devices');
  const parts = (name: string) => (devices ? childElements(devices, name) : []);
  const disks = parts('disk').map((element) => readDisk(element, host));
  const context: ReachContext = {
    inPools: (path) => host.volumes.has(path) || isInPoolDirectory(path, host),
    isHostFirmware: (path) => host.loaders.includes(path),
    device: (key) => host.devices.get(key) ?? unchecked,
  };
  const os = firstChild(root, 'os');
  const type = os && firstChild(os, 'type');
  const facts = readMachineXml(xml);
  return {
    xml,
    arch: host.arch,
    machineType: type && attribute(type, 'machine'),
    osId: facts.osId,
    vcpus: facts.vcpus,
    memoryBytes: facts.memoryBytes,
    firmware: facts.firmware,
    tpm: parts('tpm').length > 0,
    disks: disks.map(({ disk }) => disk),
    interfaces: parts('interface').map((element) => readCard(element, host)),
    reach: [
      ...disks.flatMap(({ reach }) => reach),
      ...reachingParts(root, context),
    ],
    changes: draft.changes,
    warnings: draft.warnings,
  };
};
