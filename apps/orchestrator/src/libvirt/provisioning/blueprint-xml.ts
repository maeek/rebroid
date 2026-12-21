import type {
  BlueprintDiskBus,
  BlueprintDiskFormat,
  MachineBlueprint,
} from '../contracts/libvirt-machine-provisioning';

const escape = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

/** What the host contributes to a new domain's XML. */
export interface BlueprintHost {
  arch: string;
  machineType: string | null;
  virtType: 'kvm' | 'qemu';
  /** The name of each pool the blueprint names, by UUID. */
  poolNames: ReadonlyMap<string, string>;
  /** The format of each volume the blueprint uses as it is, by `poolUuid/volume`. */
  volumeFormats: ReadonlyMap<string, BlueprintDiskFormat | 'iso'>;
}

const LIBOSINFO_NAMESPACE = 'http://libosinfo.org/xmlns/libvirt/domain/1.0';

const prefixes: Record<BlueprintDiskBus | 'cdrom', string> = {
  virtio: 'vd',
  sata: 'sd',
  scsi: 'sd',
  cdrom: 'sd',
};

/** `a`, `b`, …, `z`, `aa`, `ab`: the letters libvirt gives the n-th disk of a bus. */
const driveLetters = (index: number): string => {
  let letters = '';
  let rest = index;
  do {
    letters = String.fromCharCode(97 + (rest % 26)) + letters;
    rest = Math.floor(rest / 26) - 1;
  } while (rest >= 0);
  return letters;
};

/** Hands out `vda`, `sda`, … so disks on the same prefix never share a name. */
class TargetNames {
  private readonly next = new Map<string, number>();

  take(bus: BlueprintDiskBus | 'cdrom'): string {
    const prefix = prefixes[bus];
    const index = this.next.get(prefix) ?? 0;
    this.next.set(prefix, index + 1);
    return `${prefix}${driveLetters(index)}`;
  }
}

const poolName = (host: BlueprintHost, poolUuid: string): string => {
  const name = host.poolNames.get(poolUuid);
  if (!name) throw new Error(`Unknown pool ${poolUuid}.`);
  return name;
};

const diskFormat = (
  host: BlueprintHost,
  source: MachineBlueprint['disks'][number],
): BlueprintDiskFormat => {
  if (source.kind === 'new') return source.format;
  if (source.kind === 'clone') return 'qcow2';
  const format = host.volumeFormats.get(`${source.poolUuid}/${source.volume}`);
  return format === 'raw' || format === 'iso' ? 'raw' : 'qcow2';
};

const isX86 = (arch: string) => arch === 'x86_64' || arch === 'i686';

const osElement = (blueprint: MachineBlueprint, host: BlueprintHost) => {
  const machine = host.machineType ?? (isX86(host.arch) ? 'q35' : 'virt');
  const type = `<type arch="${escape(host.arch)}" machine="${escape(machine)}">hvm</type>`;
  if (blueprint.firmware === 'bios') return `<os>${type}</os>`;
  const secure = blueprint.firmware === 'uefi-secure' ? 'yes' : 'no';
  return `<os firmware="efi">${type}<firmware><feature enabled="${secure}" name="secure-boot"/><feature enabled="${secure}" name="enrolled-keys"/></firmware></os>`;
};

const featuresElement = (blueprint: MachineBlueprint, host: BlueprintHost) => {
  if (!isX86(host.arch)) return '<features><acpi/></features>';
  const hyperv = blueprint.hyperv
    ? '<hyperv mode="custom"><relaxed state="on"/><vapic state="on"/><spinlocks state="on" retries="8191"/><vpindex state="on"/><synic state="on"/><stimer state="on"/></hyperv><vmport state="off"/>'
    : '<vmport state="off"/>';
  const smm = blueprint.firmware === 'uefi-secure' ? '<smm state="on"/>' : '';
  return `<features><acpi/><apic/>${hyperv}${smm}</features>`;
};

const clockElement = (blueprint: MachineBlueprint, host: BlueprintHost) => {
  if (!isX86(host.arch)) return `<clock offset="${blueprint.clock}"/>`;
  const hypervClock = blueprint.hyperv
    ? '<timer name="hypervclock" present="yes"/>'
    : '';
  return `<clock offset="${blueprint.clock}"><timer name="rtc" tickpolicy="catchup"/><timer name="pit" tickpolicy="delay"/><timer name="hpet" present="no"/>${hypervClock}</clock>`;
};

const diskElements = (
  blueprint: MachineBlueprint,
  host: BlueprintHost,
  targets: TargetNames,
) => {
  const cdBus = isX86(host.arch) ? 'sata' : 'scsi';
  const firstDiskOrder = blueprint.cdrom ? 2 : 1;
  const disks = blueprint.disks.map((source, index) => {
    const format = diskFormat(host, source);
    const discard = format === 'qcow2' ? ' discard="unmap"' : '';
    const boot = index === 0 ? `<boot order="${firstDiskOrder}"/>` : '';
    return `<disk type="volume" device="disk"><driver name="qemu" type="${format}"${discard}/><source pool="${escape(poolName(host, source.poolUuid))}" volume="${escape(source.volume)}"/><target dev="${targets.take(blueprint.diskBus)}" bus="${blueprint.diskBus}"/>${boot}</disk>`;
  });
  // A machine always gets a CD drive, so an image can be inserted later without a restart.
  const cdTarget = `<target dev="${targets.take('cdrom')}" bus="${cdBus}"/>`;
  const cdrom = blueprint.cdrom
    ? `<disk type="volume" device="cdrom"><driver name="qemu" type="raw"/><source pool="${escape(poolName(host, blueprint.cdrom.poolUuid))}" volume="${escape(blueprint.cdrom.volume)}"/>${cdTarget}<readonly/><boot order="1"/></disk>`
    : `<disk type="file" device="cdrom"><driver name="qemu" type="raw"/>${cdTarget}<readonly/></disk>`;
  return [...disks, cdrom].join('');
};

const interfaceElement = (blueprint: MachineBlueprint) => {
  const { network } = blueprint;
  if (!network) return '';
  const source =
    network.kind === 'network'
      ? `<source network="${escape(network.name)}"/>`
      : `<source bridge="${escape(network.name)}"/>`;
  const mac = network.mac ? `<mac address="${escape(network.mac)}"/>` : '';
  return `<interface type="${network.kind}">${mac}${source}<model type="${blueprint.nicModel}"/></interface>`;
};

const controllerElements = (
  blueprint: MachineBlueprint,
  host: BlueprintHost,
) => {
  const scsi =
    blueprint.diskBus === 'scsi' || !isX86(host.arch)
      ? '<controller type="scsi" model="virtio-scsi"/>'
      : '';
  return `<controller type="usb" model="qemu-xhci" ports="15"/>${scsi}`;
};

const extraDevices = (blueprint: MachineBlueprint, host: BlueprintHost) => {
  const devices: string[] = [];
  if (blueprint.guestAgent) {
    devices.push(
      '<channel type="unix"><target type="virtio" name="org.qemu.guest_agent.0"/></channel>',
    );
  }
  devices.push(
    `<video><model type="${blueprint.video}" primary="yes"/></video>`,
  );
  if (blueprint.sound) {
    devices.push(`<sound model="${isX86(host.arch) ? 'ich9' : 'usb'}"/>`);
  }
  if (blueprint.tpm) {
    const model = isX86(host.arch) ? 'tpm-crb' : 'tpm-tis';
    devices.push(
      `<tpm model="${model}"><backend type="emulator" version="2.0"/></tpm>`,
    );
  }
  devices.push(
    '<memballoon model="virtio"/>',
    '<rng model="virtio"><backend model="random">/dev/urandom</backend></rng>',
  );
  return devices.join('');
};

/**
 * The domain XML of a new machine. Console graphics, the tablet and the
 * clipboard channel are left to the console setup, which runs on the result.
 * Every disk refers to its volume by pool and name, so the XML does not
 * depend on where the pool keeps its files.
 */
export const blueprintDomainXml = (
  blueprint: MachineBlueprint,
  host: BlueprintHost,
): string => {
  const targets = new TargetNames();
  const metadata = blueprint.osId
    ? `<metadata><libosinfo:libosinfo xmlns:libosinfo="${LIBOSINFO_NAMESPACE}"><libosinfo:os id="${escape(blueprint.osId)}"/></libosinfo:libosinfo></metadata>`
    : '';
  const cpu =
    blueprint.cpuMode === 'host-passthrough'
      ? '<cpu mode="host-passthrough" check="none" migratable="on"/>'
      : '<cpu mode="host-model" check="partial"/>';
  return [
    `<domain type="${host.virtType}">`,
    `<name>${escape(blueprint.name)}</name>`,
    `<uuid>${escape(blueprint.uuid)}</uuid>`,
    metadata,
    `<memory unit="MiB">${blueprint.memoryMib}</memory>`,
    `<currentMemory unit="MiB">${blueprint.memoryMib}</currentMemory>`,
    `<vcpu placement="static">${blueprint.vcpus}</vcpu>`,
    osElement(blueprint, host),
    featuresElement(blueprint, host),
    host.virtType === 'kvm' ? cpu : '',
    clockElement(blueprint, host),
    '<on_poweroff>destroy</on_poweroff><on_reboot>restart</on_reboot><on_crash>destroy</on_crash>',
    isX86(host.arch)
      ? '<pm><suspend-to-mem enabled="no"/><suspend-to-disk enabled="no"/></pm>'
      : '',
    '<devices>',
    diskElements(blueprint, host, targets),
    controllerElements(blueprint, host),
    interfaceElement(blueprint),
    extraDevices(blueprint, host),
    '</devices>',
    '</domain>',
  ].join('');
};

/** The XML of a new, empty volume. */
export const newVolumeXml = (
  name: string,
  sizeBytes: number,
  format: BlueprintDiskFormat,
): string =>
  `<volume><name>${escape(name)}</name><capacity unit="bytes">${sizeBytes}</capacity><allocation unit="bytes">0</allocation><target><format type="${format}"/></target></volume>`;

/** The XML of a full copy of a volume, as qcow2, grown to `sizeBytes`. */
export const copiedVolumeXml = (name: string, sizeBytes: number): string =>
  `<volume><name>${escape(name)}</name><capacity unit="bytes">${sizeBytes}</capacity><target><format type="qcow2"/></target></volume>`;

/** The XML of a thin qcow2 overlay that reads unchanged blocks from `backing`. */
export const linkedVolumeXml = (
  name: string,
  sizeBytes: number,
  backing: { path: string; format: string },
): string =>
  `<volume><name>${escape(name)}</name><capacity unit="bytes">${sizeBytes}</capacity><target><format type="qcow2"/></target><backingStore><path>${escape(backing.path)}</path><format type="${escape(backing.format)}"/></backingStore></volume>`;

/**
 * Puts each element of XML that Rebroid wrote on its own indented line, so the preview reads as libvirt's own
 * definitions do. An element that holds only text stays on one line.
 */
export const indentXml = (xml: string, unit = '  '): string => {
  const tokens = xml.match(/<[^>]+>|[^<]+/g) ?? [];
  const lines: string[] = [];
  let depth = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const next = tokens[index + 1];
    const after = tokens[index + 2];
    if (token.startsWith('</')) {
      depth = Math.max(0, depth - 1);
      lines.push(unit.repeat(depth) + token);
    } else if (
      token.startsWith('<?') ||
      token.startsWith('<!') ||
      token.endsWith('/>')
    ) {
      lines.push(unit.repeat(depth) + token);
    } else if (token.startsWith('<')) {
      if (next?.startsWith('</')) {
        lines.push(unit.repeat(depth) + token + next);
        index += 1;
      } else if (
        next !== undefined &&
        !next.startsWith('<') &&
        after?.startsWith('</')
      ) {
        lines.push(unit.repeat(depth) + token + next + after);
        index += 2;
      } else {
        lines.push(unit.repeat(depth) + token);
        depth += 1;
      }
    } else if (token.trim()) {
      lines.push(unit.repeat(depth) + token.trim());
    }
  }
  return lines.join('\n');
};
