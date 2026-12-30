/**
 * Limits and names that forms, path checks and the request schemas share. This
 * file has no zod, so browser code can import it.
 */

/** A machine, snapshot, checkpoint or storage pool made in Rebroid: letters, digits, dot, dash and underscore, starting with a letter or digit. */
export const libvirtNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Turns what a person calls a machine into a name the host accepts, such as `Web server` → `web-server`. */
export const machineNameFrom = (displayName: string): string =>
  displayName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");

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

/**
 * The virtio-win image that Red Hat and the Fedora project build: the drivers
 * and the guest agents of Windows on QEMU. The project's own page names this
 * address, which always leads to its latest stable version.
 */
export const defaultGuestToolsUrl =
  "https://fedorapeople.org/groups/virt/virtio-win/direct-downloads/stable-virtio/virtio-win.iso";

export const guestToolsLimits = {
  url: 2_048,
  /** The largest image that Rebroid downloads: 8 GiB. */
  bytes: 8 * 1024 ** 3,
} as const;

/** Only a volume with this ending can be approved as guest tools. */
export const isDiscImageName = (name: string): boolean => /\.iso$/i.test(name);

/**
 * Only HTTPS, because what is behind the link runs in guests. A user name or a
 * password in it would be kept and shown to every administrator.
 */
export const isGuestToolsUrl = (value: string): boolean => {
  if (value.length > guestToolsLimits.url || !URL.canParse(value)) return false;
  const { protocol, username, password } = new URL(value);
  return protocol === "https:" && username === "" && password === "";
};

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
