// Finds, verifies and pins a new libvirt release for the update workflow
// (.github/workflows/libvirt-update.yml). Results are printed as JSON.
//
//   node scripts/libvirt-update.mts current
//   node scripts/libvirt-update.mts bump [--version <x.y.z>] [--sha256 <hex>] [--dry-run]
//   node scripts/libvirt-update.mts encoding-diff <old libvirt-release.json>
//
// bump finds the newest stable release on download.libvirt.org (or the
// given version), checks its signature against libvirt-signing-keys.asc in a
// throwaway GNUPGHOME and, unless --dry-run, rewrites libvirt-release.json.
// encoding-diff exits 1 when an allowlisted procedure encodes differently in
// the pinned release than in the old one.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  fetchBytes,
  loadProtocolInputs,
  parsePin,
  type Download,
  type LibvirtPin,
} from "./libvirt-release.mts";

export const DOWNLOAD_BASE = "https://download.libvirt.org/";

/**
 * Primary fingerprints of the keys allowed to sign libvirt releases. The
 * public keys are in libvirt-signing-keys.asc; the README says where they
 * come from.
 */
export const LIBVIRT_SIGNING_KEYS = [
  "453B65310595562855471199CA68BE8010084C9C",
] as const;

const PIN_FILE = "libvirt-release.json";
const KEY_FILE = "libvirt-signing-keys.asc";
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;

export type LibvirtRelease = {
  version: string;
  url: string;
  signatureUrl: string;
};

/** Orders `x.y.z` versions numerically. */
export function compareVersions(left: string, right: string): number {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

export const releaseOf = (version: string): LibvirtRelease => ({
  version,
  url: `${DOWNLOAD_BASE}libvirt-${version}.tar.xz`,
  signatureUrl: `${DOWNLOAD_BASE}libvirt-${version}.tar.xz.asc`,
});

/**
 * Reads the download index and returns the newest stable release whose
 * tarball and signature are both published. Release candidates
 * (`libvirt-x.y.z-rcN`) never match.
 */
export function latestStableRelease(listing: string): LibvirtRelease {
  const files = new Set(
    [...listing.matchAll(/href="([^"]+)"/g)].map((match) => match[1]!),
  );
  const versions = [...files]
    .map((file) => /^libvirt-(\d+\.\d+\.\d+)\.tar\.xz$/.exec(file)?.[1])
    .filter((version): version is string => version !== undefined)
    .filter((version) => files.has(`libvirt-${version}.tar.xz.asc`))
    .sort(compareVersions);
  const latest = versions.at(-1);
  if (!latest) {
    throw new Error(`${DOWNLOAD_BASE} lists no signed libvirt release`);
  }
  return releaseOf(latest);
}

/**
 * Verifies a detached signature with gpg in a throwaway GNUPGHOME that holds
 * only the keys in `keyFile`. The signing key's primary fingerprint must be
 * in `fingerprints`; returns it.
 */
export function verifySignature({
  file,
  signature,
  keyFile,
  fingerprints,
}: {
  file: string;
  signature: string;
  keyFile: string;
  fingerprints: readonly string[];
}): string {
  const home = mkdtempSync(join(tmpdir(), "libvirt-rpc-gnupg-"));
  const gpg = (...args: string[]) =>
    spawnSync("gpg", ["--batch", "--no-tty", ...args], {
      env: { ...process.env, GNUPGHOME: home },
      encoding: "utf8",
    });
  try {
    const imported = gpg("--quiet", "--import", keyFile);
    if (imported.error) throw imported.error;
    if (imported.status !== 0) {
      throw new Error(`gpg could not import ${keyFile}: ${imported.stderr}`);
    }
    const verified = gpg("--status-fd", "1", "--verify", signature, file);
    if (verified.error) throw verified.error;
    const status = verified.stdout.split("\n");
    const valid = status
      .map((line) =>
        /^\[GNUPG:\] VALIDSIG (?:\S+ ){9}([0-9A-F]{40})$/.exec(line),
      )
      .find((match) => match !== null);
    const good = status.some((line) => line.startsWith("[GNUPG:] GOODSIG "));
    if (verified.status !== 0 || !good || !valid) {
      throw new Error(
        `Bad or unverifiable signature ${signature} for ${file}: ${verified.stderr.trim()}`,
      );
    }
    const fingerprint = valid[1]!;
    if (!fingerprints.includes(fingerprint)) {
      throw new Error(
        `${signature} is signed by ${fingerprint}, which is not a pinned libvirt signing key`,
      );
    }
    return fingerprint;
  } finally {
    spawnSync("gpgconf", ["--kill", "all"], {
      env: { ...process.env, GNUPGHOME: home },
    });
    rmSync(home, { recursive: true, force: true });
  }
}

export type UpdateResult =
  | { update: false; written: false; current: string; version: string }
  | ({ update: true; written: boolean; current: string } & LibvirtPin & {
        fingerprint: string;
      });

/**
 * Finds the newest stable release (or `version`), and when it is newer than
 * the pin downloads it, checks its signature against the committed keys and
 * pins it. The verified tarball goes to `.cache/`, where the generator looks
 * for it. `dryRun` verifies everything but writes nothing; `sha256` refuses a
 * tarball other than the one an earlier run tested.
 */
export async function updatePin({
  root,
  version,
  sha256,
  dryRun = false,
  download = fetchBytes,
  fingerprints = LIBVIRT_SIGNING_KEYS,
}: {
  root: string;
  version?: string;
  sha256?: string;
  dryRun?: boolean;
  download?: Download;
  fingerprints?: readonly string[];
}): Promise<UpdateResult> {
  const pinPath = join(root, PIN_FILE);
  const current = parsePin(readFileSync(pinPath, "utf8")).version;
  if (version !== undefined && !STABLE_VERSION.test(version)) {
    throw new Error(`Not a stable libvirt version: ${JSON.stringify(version)}`);
  }
  const release =
    version === undefined
      ? latestStableRelease(
          new TextDecoder().decode(await download(DOWNLOAD_BASE)),
        )
      : releaseOf(version);
  if (compareVersions(release.version, current) <= 0) {
    return { update: false, written: false, current, version: release.version };
  }

  const tarball = await download(release.url);
  const actual = createHash("sha256").update(tarball).digest("hex");
  if (sha256 !== undefined && actual !== sha256) {
    throw new Error(
      `SHA-256 mismatch for ${release.url}: expected ${sha256}, got ${actual}`,
    );
  }
  const scratch = mkdtempSync(join(tmpdir(), "lvu-"));
  let fingerprint: string;
  try {
    const file = join(scratch, `libvirt-${release.version}.tar.xz`);
    writeFileSync(file, tarball);
    writeFileSync(`${file}.asc`, await download(release.signatureUrl));
    fingerprint = verifySignature({
      file,
      signature: `${file}.asc`,
      keyFile: join(root, KEY_FILE),
      fingerprints,
    });
    const pin = parsePin(
      JSON.stringify({
        version: release.version,
        url: release.url,
        sha256: actual,
      }),
    );
    if (!dryRun) {
      const cache = join(root, ".cache");
      mkdirSync(cache, { recursive: true });
      // Copy, then rename within the cache: tmpdir may be another file system.
      const cached = join(cache, `libvirt-${release.version}.tar.xz`);
      copyFileSync(file, `${cached}.partial`);
      renameSync(`${cached}.partial`, cached);
      writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
    }
    return { update: true, written: !dryRun, current, ...pin, fingerprint };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Envelope files and allowlisted procedures that encode differently. */
export async function encodingDiff({
  root,
  oldPin,
}: {
  root: string;
  oldPin: LibvirtPin;
}): Promise<string[]> {
  const { encodingChanges } = await import("./generator/generate.mts");
  const cacheDirectory = join(root, ".cache");
  const allowlist = readFileSync(join(root, "scripts/allowlist.txt"), "utf8");
  const pin = parsePin(readFileSync(join(root, PIN_FILE), "utf8"));
  const before = await loadProtocolInputs({ pin: oldPin, cacheDirectory });
  const after = await loadProtocolInputs({ pin, cacheDirectory });
  return encodingChanges({ ...before, allowlist }, { ...after, allowlist });
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: "string" },
      sha256: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const [command, argument] = positionals;
  const print = (value: unknown): void =>
    console.log(JSON.stringify(value, null, 2));
  if (command === "current") {
    print(parsePin(readFileSync(join(root, PIN_FILE), "utf8")));
  } else if (command === "bump") {
    print(
      await updatePin({
        root,
        version: values.version || undefined,
        sha256: values.sha256 || undefined,
        dryRun: values["dry-run"],
      }),
    );
  } else if (command === "encoding-diff" && argument) {
    const changed = await encodingDiff({
      root,
      oldPin: parsePin(readFileSync(argument, "utf8")),
    });
    print({ changed });
    if (changed.length > 0) process.exitCode = 1;
  } else {
    console.error(
      "Usage: libvirt-update.mts current | bump [--version <x.y.z>] [--sha256 <hex>] [--dry-run] | encoding-diff <old-pin.json>",
    );
    process.exitCode = 2;
  }
}
