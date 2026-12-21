import { randomBytes } from 'node:crypto';
import type {
  BlueprintCpuMode,
  BlueprintDiskBus,
  BlueprintDiskFormat,
  BlueprintFirmware,
  BlueprintNetwork,
  BlueprintNicModel,
  BlueprintVideo,
  BlueprintVolumeRef,
  MachineBlueprint,
} from '../../libvirt/contracts/libvirt-machine-provisioning';
import { MACHINE_NAME_PATTERN } from '../../libvirt/contracts/libvirt-machine-provisioning';
import { isOsPresetId, osPresets, type OsPresetId } from './os-presets';

export const firmwares: readonly BlueprintFirmware[] = [
  'bios',
  'uefi',
  'uefi-secure',
];
export const diskBuses: readonly BlueprintDiskBus[] = [
  'virtio',
  'sata',
  'scsi',
];
export const nicModels: readonly BlueprintNicModel[] = [
  'virtio',
  'e1000e',
  'rtl8139',
];
export const videoModels: readonly BlueprintVideo[] = [
  'virtio',
  'qxl',
  'vga',
  'bochs',
];
export const cpuModes: readonly BlueprintCpuMode[] = [
  'host-passthrough',
  'host-model',
];
export const diskFormats: readonly BlueprintDiskFormat[] = ['qcow2', 'raw'];

/** Where the system disk of a new machine comes from. The volume name follows the machine's. */
type RecipeDisk =
  | {
      kind: 'new';
      poolUuid: string;
      sizeBytes: number;
      format: BlueprintDiskFormat;
    }
  | {
      kind: 'clone';
      poolUuid: string;
      from: BlueprintVolumeRef;
      mode: 'copy' | 'linked';
      sizeBytes: number | null;
    }
  | { kind: 'existing'; poolUuid: string; volume: string };

/**
 * Everything about a new machine except its names: what the create form sends
 * and what a template keeps. The OS preset only names the system for its icon
 * and libosinfo id; every hardware value is explicit.
 */
export interface MachineRecipe {
  osPreset: OsPresetId;
  vcpus: number;
  memoryMib: number;
  firmware: BlueprintFirmware;
  tpm: boolean;
  cpuMode: BlueprintCpuMode;
  diskBus: BlueprintDiskBus;
  nicModel: BlueprintNicModel;
  video: BlueprintVideo;
  sound: boolean;
  guestAgent: boolean;
  clock: 'utc' | 'localtime';
  hyperv: boolean;
  disk: RecipeDisk | null;
  cdrom: BlueprintVolumeRef | null;
  network: RecipeNetwork | null;
  autostart: boolean;
}

/**
 * The machine's network card. On a libvirt network it can keep one IPv4
 * address: the network then hands that address to the card's MAC by DHCP.
 */
interface RecipeNetwork extends BlueprintNetwork {
  mac: string | null;
  fixedIp: string | null;
}

const recipeLimits = {
  maxVcpus: 512,
  maxMemoryMib: 4 * 1024 * 1024,
  maxDiskBytes: 64 * 1024 ** 4,
  minDiskBytes: 64 * 1024 ** 2,
} as const;

/** A recipe or name that cannot become a machine, with the field it is about. */
export class RecipeError extends Error {
  override name = 'RecipeError';

  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const volumePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const networkPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** A unicast, lowercase MAC address. */
const macPattern = /^[0-9a-f][02468ace](:[0-9a-f]{2}){5}$/;
const ipv4Pattern =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

type Reader = (field: string) => unknown;

const objectOf = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RecipeError(field, 'Expected an object.');
  }
  return value as Record<string, unknown>;
};

const readerOf =
  (input: Record<string, unknown>): Reader =>
  (field) =>
    input[field];

const oneOf = <T extends string>(
  value: unknown,
  options: readonly T[],
  field: string,
): T => {
  if (
    typeof value === 'string' &&
    (options as readonly string[]).includes(value)
  ) {
    return value as T;
  }
  throw new RecipeError(field, `Expected one of ${options.join(', ')}.`);
};

const integer = (value: unknown, min: number, max: number, field: string) => {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new RecipeError(
      field,
      `Expected a whole number from ${min} to ${max}.`,
    );
  }
  return value;
};

const boolean = (value: unknown, field: string) => {
  if (typeof value !== 'boolean')
    throw new RecipeError(field, 'Expected true or false.');
  return value;
};

const uuid = (value: unknown, field: string) => {
  if (typeof value !== 'string' || !uuidPattern.test(value)) {
    throw new RecipeError(field, 'Expected a UUID.');
  }
  return value.toLowerCase();
};

const volumeName = (value: unknown, field: string) => {
  if (
    typeof value !== 'string' ||
    !volumePattern.test(value) ||
    value.includes('..')
  ) {
    throw new RecipeError(field, 'Expected a volume name.');
  }
  return value;
};

const volumeRef = (value: unknown, field: string): BlueprintVolumeRef => {
  const read = readerOf(objectOf(value, field));
  return {
    poolUuid: uuid(read('poolUuid'), `${field}.poolUuid`),
    volume: volumeName(read('volume'), `${field}.volume`),
  };
};

const diskSize = (value: unknown, field: string) =>
  integer(value, recipeLimits.minDiskBytes, recipeLimits.maxDiskBytes, field);

const parseDisk = (value: unknown): RecipeDisk | null => {
  if (value === null || value === undefined) return null;
  const read = readerOf(objectOf(value, 'disk'));
  const kind = oneOf(
    read('kind'),
    ['new', 'clone', 'existing'] as const,
    'disk.kind',
  );
  const poolUuid = uuid(read('poolUuid'), 'disk.poolUuid');
  if (kind === 'new') {
    return {
      kind,
      poolUuid,
      sizeBytes: diskSize(read('sizeBytes'), 'disk.sizeBytes'),
      format: oneOf(read('format'), diskFormats, 'disk.format'),
    };
  }
  if (kind === 'clone') {
    const size = read('sizeBytes');
    return {
      kind,
      poolUuid,
      from: volumeRef(read('from'), 'disk.from'),
      mode: oneOf(read('mode'), ['copy', 'linked'] as const, 'disk.mode'),
      sizeBytes:
        size === null || size === undefined
          ? null
          : diskSize(size, 'disk.sizeBytes'),
    };
  }
  return { kind, poolUuid, volume: volumeName(read('volume'), 'disk.volume') };
};

const optionalText = (
  value: unknown,
  pattern: RegExp,
  field: string,
  message: string,
): string | null => {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : null;
  if (text === null || !pattern.test(text))
    throw new RecipeError(field, message);
  return text;
};

const parseNetwork = (
  value: unknown,
  forTemplate: boolean,
): RecipeNetwork | null => {
  if (value === null || value === undefined) return null;
  const read = readerOf(objectOf(value, 'network'));
  const kind = oneOf(
    read('kind'),
    ['network', 'bridge'] as const,
    'network.kind',
  );
  const name = read('name');
  if (typeof name !== 'string' || !networkPattern.test(name)) {
    throw new RecipeError('network.name', 'Expected a network or bridge name.');
  }
  const mac = optionalText(
    read('mac'),
    macPattern,
    'network.mac',
    'Expected a unicast MAC address such as 52:54:00:12:34:56.',
  );
  const fixedIp = optionalText(
    read('fixedIp'),
    ipv4Pattern,
    'network.fixedIp',
    'Expected an IPv4 address.',
  );
  if (forTemplate && (mac || fixedIp)) {
    throw new RecipeError(
      mac ? 'network.mac' : 'network.fixedIp',
      'Every machine from a template needs its own address: set it on the machine.',
    );
  }
  if (fixedIp && kind !== 'network') {
    throw new RecipeError(
      'network.fixedIp',
      'Only a libvirt network hands out fixed addresses.',
    );
  }
  return { kind, name, mac, fixedIp };
};

/**
 * Reads a recipe from untrusted input: the create request or a stored
 * template. A template cannot use an existing disk, because every machine
 * made from it would share that disk.
 */
export const parseRecipe = (
  input: unknown,
  { forTemplate }: { forTemplate: boolean },
): MachineRecipe => {
  const read = readerOf(objectOf(input, 'recipe'));
  const osPreset = read('osPreset');
  if (!isOsPresetId(osPreset)) {
    throw new RecipeError('osPreset', 'Expected a known operating system.');
  }
  const firmware = oneOf(read('firmware'), firmwares, 'firmware');
  const recipe: MachineRecipe = {
    osPreset,
    vcpus: integer(read('vcpus'), 1, recipeLimits.maxVcpus, 'vcpus'),
    memoryMib: integer(
      read('memoryMib'),
      128,
      recipeLimits.maxMemoryMib,
      'memoryMib',
    ),
    firmware,
    tpm: boolean(read('tpm'), 'tpm'),
    cpuMode: oneOf(read('cpuMode'), cpuModes, 'cpuMode'),
    diskBus: oneOf(read('diskBus'), diskBuses, 'diskBus'),
    nicModel: oneOf(read('nicModel'), nicModels, 'nicModel'),
    video: oneOf(read('video'), videoModels, 'video'),
    sound: boolean(read('sound'), 'sound'),
    guestAgent: boolean(read('guestAgent'), 'guestAgent'),
    clock: oneOf(read('clock'), ['utc', 'localtime'] as const, 'clock'),
    hyperv: boolean(read('hyperv'), 'hyperv'),
    disk: parseDisk(read('disk')),
    cdrom: read('cdrom') ? volumeRef(read('cdrom'), 'cdrom') : null,
    network: parseNetwork(read('network'), forTemplate),
    autostart: boolean(read('autostart'), 'autostart'),
  };
  if (forTemplate && recipe.disk?.kind === 'existing') {
    throw new RecipeError(
      'disk.kind',
      'A template creates a disk for each machine: use a new disk or a copy.',
    );
  }
  if (!recipe.disk && !recipe.cdrom) {
    throw new RecipeError(
      'disk',
      'Give the machine a disk or an installation image.',
    );
  }
  return recipe;
};

/** The volume a machine's system disk gets: its own name with the format's extension. */
const volumeNameFor = (
  machineName: string,
  format: BlueprintDiskFormat,
): string => `${machineName}.${format === 'raw' ? 'img' : 'qcow2'}`;

/** Turns a recipe into a blueprint for the machine `name`, creating its disk next to the machine's name. */
export const blueprintOf = (
  recipe: MachineRecipe,
  name: string,
  uuid: string,
): MachineBlueprint => {
  const preset = osPresets[recipe.osPreset];
  const disks: MachineBlueprint['disks'] = [];
  const { disk } = recipe;
  if (disk?.kind === 'new') {
    disks.push({ ...disk, volume: volumeNameFor(name, disk.format) });
  } else if (disk?.kind === 'clone') {
    disks.push({ ...disk, volume: volumeNameFor(name, 'qcow2') });
  } else if (disk?.kind === 'existing') {
    disks.push(disk);
  }
  return {
    name,
    uuid,
    osId: preset.osId,
    vcpus: recipe.vcpus,
    memoryMib: recipe.memoryMib,
    firmware: recipe.firmware,
    tpm: recipe.tpm,
    cpuMode: recipe.cpuMode,
    clock: recipe.clock,
    hyperv: recipe.hyperv,
    diskBus: recipe.diskBus,
    disks,
    cdrom: recipe.cdrom,
    network: recipe.network
      ? {
          kind: recipe.network.kind,
          name: recipe.network.name,
          mac: recipe.network.mac,
        }
      : null,
    nicModel: recipe.nicModel,
    video: recipe.video,
    sound: recipe.sound,
    guestAgent: recipe.guestAgent,
  };
};

/** A libvirt name for a machine: checked as given. */
export const parseMachineName = (value: unknown): string => {
  if (typeof value !== 'string' || !MACHINE_NAME_PATTERN.test(value)) {
    throw new RecipeError(
      'name',
      'Use letters, digits, dots, underscores and hyphens, starting with a letter or digit (64 at most).',
    );
  }
  return value;
};

/**
 * A libvirt name made from a display name, for people who never see it:
 * lowercase letters, digits and hyphens, with a short random suffix so two
 * machines called the same never clash.
 */
export const generatedMachineName = (
  displayName: string,
  suffix: string = randomBytes(3).toString('hex'),
): string => {
  const slug = displayName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return `${slug || 'vm'}-${suffix}`;
};
