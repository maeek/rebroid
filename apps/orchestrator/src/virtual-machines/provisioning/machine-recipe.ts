import { randomBytes } from 'node:crypto';
import {
  cpuModes,
  diskBuses,
  diskFormats,
  firmwares,
  machineClocks,
  nicModels,
  type OsPresetId,
  videoModels,
} from '@rebroid/core/virtual-machines/provisioning';
import {
  type BlueprintDiskFormat,
  type MachineBlueprint,
  isExistingObjectName,
  MACHINE_NAME_PATTERN,
} from '@rebroid/libvirt-adapter/contracts';
import { z } from 'zod';
import { isOsPresetId, osPresets } from './os-presets';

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
/** A unicast, lowercase MAC address. */
const macPattern = /^[0-9a-f][02468ace](:[0-9a-f]{2}){5}$/;
const ipv4Pattern =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

// Each error is shown to the administrator, next to the field it is about.
const notAnObject = 'Expected an object.';

const oneOf = <const T extends readonly string[]>(options: T) =>
  z.enum(options, { error: `Expected one of ${options.join(', ')}.` });

const whole = (min: number, max: number) => {
  const error = `Expected a whole number from ${min} to ${max}.`;
  return z.int({ error }).min(min, { error }).max(max, { error });
};

/** A choice of objects by their `kind`. */
const byKind = (kinds: readonly string[]) => ({
  error: ({ code }: { code?: string }) =>
    code === 'invalid_union'
      ? `Expected one of ${kinds.join(', ')}.`
      : notAnObject,
});

const flag = z.boolean({ error: 'Expected true or false.' });
const uuid = z
  .string({ error: 'Expected a UUID.' })
  .regex(uuidPattern, { error: 'Expected a UUID.' })
  .toLowerCase();
/** The name of something that exists on the host: one to use, copy or insert. */
const existingName = (error: string) =>
  z.string({ error }).refine(isExistingObjectName, { error });
const volumeName = existingName('Expected a volume name.');
const volumeRef = z.object(
  { poolUuid: uuid, volume: volumeName },
  { error: notAnObject },
);
const diskSize = whole(recipeLimits.minDiskBytes, recipeLimits.maxDiskBytes);

/** A key that may be missing, null in the recipe. */
const orNull = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? null);

const address = (pattern: RegExp, error: string) =>
  orNull(
    z
      .string({ error })
      .refine((text) => !text || pattern.test(text.trim().toLowerCase()), {
        error,
      })
      .transform((text) => text.trim().toLowerCase() || null),
  );

/** Where the system disk of a new machine comes from. The volume name follows the machine's. */
const diskSchema = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('new'),
      poolUuid: uuid,
      sizeBytes: diskSize,
      format: oneOf(diskFormats),
    }),
    z.object({
      kind: z.literal('clone'),
      poolUuid: uuid,
      from: volumeRef,
      mode: oneOf(['copy', 'linked']),
      sizeBytes: orNull(diskSize),
    }),
    z.object({
      kind: z.literal('existing'),
      poolUuid: uuid,
      volume: volumeName,
    }),
  ],
  byKind(['new', 'clone', 'existing']),
);

const networkName = existingName('Expected a network or bridge name.');
/**
 * On a libvirt network the card can keep one IPv4 address: the network then
 * hands that address to the card's MAC by DHCP.
 */
const addresses = {
  mac: address(
    macPattern,
    'Expected a unicast MAC address such as 52:54:00:12:34:56.',
  ),
  fixedIp: address(ipv4Pattern, 'Expected an IPv4 address.'),
};
const networkSchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('network'), name: networkName, ...addresses }),
    z.object({
      kind: z.literal('bridge'),
      name: networkName.refine((name) => !/\s/.test(name), {
        error: 'Expected a network or bridge name.',
      }),
      ...addresses,
    }),
  ],
  byKind(['network', 'bridge']),
);

/**
 * Everything about a new machine except its names: what the create form sends
 * and what a template keeps. The OS preset only names the system for its icon
 * and libosinfo id; every hardware value is explicit. The first wrong field is
 * reported, in this order.
 */
const recipeSchema = z.object(
  {
    osPreset: z.custom<OsPresetId>(isOsPresetId, {
      error: 'Expected a known operating system.',
    }),
    firmware: oneOf(firmwares),
    vcpus: whole(1, recipeLimits.maxVcpus),
    memoryMib: whole(128, recipeLimits.maxMemoryMib),
    tpm: flag,
    cpuMode: oneOf(cpuModes),
    diskBus: oneOf(diskBuses),
    nicModel: oneOf(nicModels),
    video: oneOf(videoModels),
    sound: flag,
    guestAgent: flag,
    clock: oneOf(machineClocks),
    hyperv: flag,
    disk: orNull(diskSchema),
    cdrom: orNull(volumeRef),
    network: orNull(networkSchema),
    autostart: flag,
  },
  { error: notAnObject },
);
export type MachineRecipe = z.output<typeof recipeSchema>;

/**
 * Reads a recipe from untrusted input: the create request or a stored
 * template. A template cannot use an existing disk, because every machine
 * made from it would share that disk.
 */
export const parseRecipe = (
  input: unknown,
  { forTemplate }: { forTemplate: boolean },
): MachineRecipe => {
  const parsed = recipeSchema.safeParse(input);
  if (!parsed.success) {
    const [{ path, message }] = parsed.error.issues;
    throw new RecipeError(path.join('.') || 'recipe', message);
  }
  const recipe = parsed.data;
  const { mac, fixedIp, kind } = recipe.network ?? {};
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
    // The only Polish letter that does not decompose.
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return `${slug || 'vm'}-${suffix}`;
};
