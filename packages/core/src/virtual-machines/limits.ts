/**
 * Limits and names that forms, path checks and the request schemas share. This
 * file has no zod, so browser code can import it.
 */

/** A machine, snapshot, checkpoint or storage pool made in Rebroid: letters, digits, dot, dash and underscore, starting with a letter or digit. */
export const libvirtNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const snapshotNameMaxLength = 64;
export const snapshotDescriptionMaxLength = 500;

/** The SSH users a host may have. */
export const sshUserPattern = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
/** Entries of an `authorized_keys` `from=` list. */
export const authorizedKeyAddressPattern = /^[A-Za-z0-9.:*?/!_-]+$/;

/** What a guest disk target is called: `vda`, `sdb`, `hdc`, `xvda`... */
export const diskTargetPattern = /^[a-z][a-z0-9]{0,31}$/;

/** A new volume in a pool. The pattern spells out both cases, since the API document has no flag that ignores case. */
export const diskVolumeNamePattern =
  /^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]{0,121}\.([Qq][Cc][Oo][Ww]2|[Rr][Aa][Ww])$/;
/** The longest name the pattern takes, without the ending. */
export const diskVolumeBaseNameMaxLength = 122;
export const diskVolumeMaxGiB = 512;

/** The domain XML a machine may be created from. */
export const machineXmlMaxLength = 1_000_000;

export const hostPathMaxLength = 4096;
/** The longest text a field of a device may have; the adapter allows some fields less. */
export const deviceFieldMaxLength = 4096;
/** An absolute path on a host, without `..` segments or control characters. */
export const isHostPath = (path: string) =>
  path.startsWith("/") &&
  path.length <= hostPathMaxLength &&
  !/[\u0000-\u001f\u007f]/.test(path) &&
  !path.split("/").includes("..");
/** A host path below `/`, which libvirt can write a backup to. */
export const isHostWritePath = (path: string) =>
  isHostPath(path) && path.split("/").some((part) => part && part !== ".");
/** A host path that names a file, which libvirt can write an image to. */
export const isHostFilePath = (path: string) =>
  isHostWritePath(path) && !/\/\.?$/.test(path);

/** The fastest a disk job may be limited to, in MiB/s. 0 is no limit. */
export const diskJobMaxSpeedMiBs = 1_000_000;

/** What a user may put on a machine. */
export const machineMetadataLimits = {
  maxTags: 20,
  maxTagLength: 32,
  maxNoteLength: 2_000,
  maxDisplayNameLength: 64,
} as const;

/** What an administrator may set on a template for new machines. */
export const machineTemplateLimits = {
  maxNameLength: 80,
  maxDescriptionLength: 500,
  maxMachinesPerUser: 1_000,
} as const;

/** The most one read of recent CPU and memory may ask for: a screenful of rows. */
export const pulseLimits = { maxMachines: 60, maxHosts: 20 } as const;

/** The keyboard layouts a guest may have. */
export const keyboardLayouts = [
  "us",
  "gb",
  "de",
  "fr",
  "es",
  "it",
  "pl",
  "se",
  "ch-de",
] as const;

/** The devices of a definition. */
export const deviceKinds = [
  "disk",
  "interface",
  "graphics",
  "controller",
  "filesystem",
  "input",
  "sound",
  "serial",
  "parallel",
  "console",
  "channel",
  "hostdev",
  "video",
  "watchdog",
  "smartcard",
  "redirdev",
  "tpm",
  "rng",
  "panic",
  "vsock",
  "audio",
  "hub",
  "redirfilter",
  "shmem",
  "memory",
  "crypto",
  "memballoon",
  "nvram",
  "iommu",
  "pstore",
  "lease",
] as const;
