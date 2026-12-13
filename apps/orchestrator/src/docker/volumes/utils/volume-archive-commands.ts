// No imports: scripts/test-volume-archive-helper.mjs runs these exact commands
// in a real container by importing this file with Node's type stripping.

export type VolumeArchiveMode = 'export' | 'import' | 'copy' | 'empty';

export interface VolumeArchiveCommand {
  entrypoint: string[];
  cmd: string[];
  /** Added after dropping every capability. */
  capabilities: string[];
  /** One mount per volume, in the order the mode takes them (copy: source, target). */
  mounts: Array<{ target: string; readOnly: boolean }>;
}

/** Flags that keep numeric ownership, modes, xattrs, ACLs and holes. */
const tarCreate =
  "tar --create --file=- --numeric-owner --xattrs --xattrs-include='*' --acls --sparse";
const tarExtract =
  "tar --extract --file=- --numeric-owner --same-owner --preserve-permissions --xattrs --xattrs-include='*' --acls";

/** CPUs a helper may use; zstd runs one worker per CPU. */
export const VOLUME_ARCHIVE_HELPER_CPUS = 2;

/**
 * Level 1 with one worker per CPU exported synthetic device data about 1.6
 * times faster than the default level 3 with a worker per host core, into
 * archives within 0.2% of the size: most device bytes are already compressed
 * (APKs, media) or compress the same either way.
 */
const zstdCompress = `zstd -q -c -1 -T${VOLUME_ARCHIVE_HELPER_CPUS}`;

/** `$0` in the scripts, so `ps` and error messages name the helper. */
const scriptName = 'volume-archive-helper';

/**
 * Fixed scripts: untrusted values (exclude patterns) only ever arrive as
 * positional arguments, so the shell never parses them. Exclude options must
 * follow the matching options, which tar applies to later patterns only.
 */
const scripts: Record<VolumeArchiveMode, string> = {
  export: `set -euo pipefail
cd /v
${tarCreate} --anchored --no-wildcards-match-slash --wildcards "$@" . | ${zstdCompress}`,
  import: `set -euo pipefail
cd /v
zstd -q -d -c | ${tarExtract}`,
  copy: `set -euo pipefail
cd /src
${tarCreate} . | ${tarExtract} -C /dst`,
  empty: `set -eu
find /v -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +`,
};

const readCapabilities = ['DAC_READ_SEARCH'];
const writeCapabilities = [
  'CHOWN',
  'FOWNER',
  'DAC_OVERRIDE',
  'MKNOD',
  'SETFCAP',
];

const modes: Record<
  VolumeArchiveMode,
  Pick<VolumeArchiveCommand, 'capabilities' | 'mounts'>
> = {
  export: {
    capabilities: readCapabilities,
    mounts: [{ target: '/v', readOnly: true }],
  },
  import: {
    capabilities: writeCapabilities,
    mounts: [{ target: '/v', readOnly: false }],
  },
  copy: {
    capabilities: [...readCapabilities, ...writeCapabilities],
    mounts: [
      { target: '/src', readOnly: true },
      { target: '/dst', readOnly: false },
    ],
  },
  empty: {
    capabilities: ['DAC_OVERRIDE', 'FOWNER'],
    mounts: [{ target: '/v', readOnly: false }],
  },
};

/** Patterns are relative to the volume root and cannot smuggle tar options or lines. */
const assertExcludePattern = (pattern: string) => {
  if (
    !pattern.startsWith('./') ||
    pattern.includes('\0') ||
    pattern.includes('\n') ||
    pattern.includes('\r')
  ) {
    throw new Error(
      `Invalid volume exclude pattern ${JSON.stringify(pattern)}: patterns start with ./ and are one line.`,
    );
  }
};

/** The helper command for a mode; `excludes` apply to export only. */
export const volumeArchiveCommand = (
  mode: VolumeArchiveMode,
  excludes: readonly string[] = [],
): VolumeArchiveCommand => {
  for (const pattern of excludes) assertExcludePattern(pattern);
  const args =
    mode === 'export' ? excludes.map((pattern) => `--exclude=${pattern}`) : [];
  return {
    entrypoint: ['/bin/sh'],
    cmd: ['-c', scripts[mode], scriptName, ...args],
    capabilities: [...modes[mode].capabilities],
    mounts: modes[mode].mounts.map((mount) => ({ ...mount })),
  };
};
