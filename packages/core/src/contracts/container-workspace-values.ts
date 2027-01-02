// Values that browser code checks with, kept apart from the schemas and zod.

/** The smallest and largest size a request may ask for. What an account may use is up to its limits. */
export const workspaceSizeRange = {
  memoryMb: { min: 512, max: 1_048_576 },
  cpus: { min: 0.5, max: 256 },
} as const;

/** How the console groups the images, in this order. */
export const workspaceImageCategories = [
  "browsers",
  "desktops",
  "office",
  "communication",
  "media",
  "development",
  "tools",
] as const;
export type WorkspaceImageCategory = (typeof workspaceImageCategories)[number];

/** The apps and desktops of this release. The console has a sentence and a glyph for each. */
export const workspaceImageIds = [
  "firefox",
  "browser",
  "chrome",
  "brave",
  "librewolf",
  "zen",
  "ungoogled-chromium",
  "desktop",
  "ubuntu-kde",
  "ubuntu-mate",
  "fedora-xfce",
  "arch-xfce",
  "alpine-xfce",
  "libreoffice",
  "obsidian",
  "calibre",
  "zotero",
  "thunderbird",
  "telegram",
  "signal",
  "webcord",
  "gimp",
  "inkscape",
  "rawtherapee",
  "blender",
  "kdenlive",
  "vlc",
  "vscode",
  "vscodium",
  "github-desktop",
  "yaak",
  "kicad",
  "filezilla",
  "doublecommander",
  "keepassxc",
  "orcaslicer",
] as const;
export type WorkspaceImageId = (typeof workspaceImageIds)[number];

/** What an administrator may set of a workspace template. */
export const workspaceTemplateLimits = {
  description: 300,
  imageReference: 512,
  groups: 256,
  servers: 256,
  containersPerUser: { min: 1, max: 20 },
  /** 0 means that it never stops by itself. */
  idleMinutes: { min: 1, max: 10_080 },
  localNetworks: 64,
  variables: 64,
  variableName: 128,
  variableValue: 4_096,
  appArguments: 2_000,
  commandArguments: 64,
  commandArgument: 1_024,
} as const;

/** What a link to a catalogue of images may hold. */
export const workspaceRegistryLimits = {
  url: 2_048,
  images: 500,
  imageId: 64,
  name: 80,
  description: 300,
  /** The size of the file in bytes. */
  file: 1_048_576,
} as const;

/**
 * The address of a catalogue file. Only HTTPS, because the file decides which
 * images run on the server. A user name or a password in it would be shown to
 * every administrator.
 */
export const isWorkspaceRegistryUrl = (value: string): boolean => {
  if (value.length > workspaceRegistryLimits.url || !URL.canParse(value))
    return false;
  const { protocol, username, password } = new URL(value);
  return protocol === "https:" && username === "" && password === "";
};

/** `kept` gives each container a home folder that outlives a stop. With `temporary` it goes with the container. */
export const workspaceHomeModes = ["kept", "temporary"] as const;
export type WorkspaceHomeMode = (typeof workspaceHomeModes)[number];

/** Whether containers can run on a server now. */
export const workspaceServerStates = [
  "ready",
  /** Its agent is not connected. */
  "away",
  /** Its agent is older than containers on agents. */
  "outdated",
  "no-engine",
  /** An administrator turned the agent off. */
  "off",
  /** The agent was deleted. Nothing is left of the containers that it ran. */
  "removed",
] as const;
export type WorkspaceServerState = (typeof workspaceServerStates)[number];

export const workspaceAudiences = ["everyone", "groups"] as const;
export type WorkspaceAudience = (typeof workspaceAudiences)[number];

const reservedVariables: ReadonlySet<string> = new Set([
  // They move the stream, or put a sign-in of its own before it.
  "PASSWORD",
  "VIEWONLY_PASSWORD",
  "SUBFOLDER",
  "DASHBOARD",
  // They download and run programs as root at every start.
  "DOCKER_MODS",
  "INSTALL_PACKAGES",
  "START_DOCKER",
  "DOCKER_VERSION",
  // What Rebroid does not offer.
  "DISABLE_SUDO",
  "NO_GAMEPAD",
  "NO_WEBCAM",
  "DISABLE_IPV6",
  "FILE_MANAGER_PATH",
  // The image and its start-up scripts depend on them.
  "HOME",
  "PATH",
  "ENV",
  "BASH_ENV",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XDG_RUNTIME_DIR",
  "PUID",
  "PGID",
  "DRI_NODE",
  "DRINODE",
  "AUTO_GPU",
]);
const reservedPrefixes =
  /^(?:SELKIES_|CUSTOM_|FILE__|PELORUS|PIXELFLUX_|S6_|LD_|PYTHON)/;

/**
 * Whether Rebroid or the start-up of the image depends on a variable, so that
 * a workspace template cannot set it.
 */
export const isReservedWorkspaceVariable = (name: string): boolean => {
  const upper = name.toUpperCase();
  return reservedVariables.has(upper) || reservedPrefixes.test(upper);
};

export const isWorkspaceVariableName = (name: string): boolean =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
  name.length <= workspaceTemplateLimits.variableName;

/**
 * A full image reference: a repository, with a registry when it is not Docker
 * Hub, then a tag, a digest or both. It ends up in the addresses of the
 * container engine, so nothing else passes.
 */
export const isWorkspaceImageReference = (value: string): boolean =>
  value.length <= workspaceTemplateLimits.imageReference &&
  !value.includes("..") &&
  /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?\/)?[a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/.test(
    value,
  );

/**
 * The folder below the home folder where the apps of a container save
 * downloads, and where files go that are sent over its screen.
 */
export const workspaceDownloadsFolder = "Downloads";

/** Why a stream ended. The last line of its `session` answer is one of these. */
export const workspaceStreamEndReasons = [
  /** The workspace stopped, was deleted or started again. */
  "machine_stopped",
  /** The browser sent nothing for the idle limit. */
  "idle",
  /** The stream was open for as long as one may be, or its ticket was never used. */
  "expired",
  /** The viewer left, or Rebroid is shutting down. */
  "closed",
  /** The account, its session or its rights changed. */
  "revoked",
  /** The stream was refused when it opened. */
  "denied",
  /** Web did not answer whether the account may still watch. */
  "unverified",
  /** The workspace or the stream relay did not answer, or broke off. */
  "upstream_failed",
  /** The browser took nothing of the picture for too long. */
  "slow_client",
  /** Too many streams were open. */
  "limit",
] as const;
export type WorkspaceStreamEndReason =
  (typeof workspaceStreamEndReasons)[number];
