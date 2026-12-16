// Fetches the pinned libvirt release and prepares the generator's inputs:
// the .x protocol files and libvirt-api.xml, which libvirt does not ship
// prebuilt and which its own scripts/apibuild.py produces from the headers.
// Everything lands in a git-ignored cache, so repeated runs are offline.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { ProtocolSource } from "./generator/generate.mts";

export type LibvirtPin = { version: string; url: string; sha256: string };

export type ProtocolInputs = {
  libvirtVersion: string;
  envelopes: ProtocolSource[];
  programs: ProtocolSource[];
  apiXml: string;
};

export type Download = (url: string) => Promise<Uint8Array>;

/** The pin file, relative to the package root. */
export const PIN_FILE = "libvirt-release.json";

const STABLE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * libvirt's LIBVIR_VERSION_NUMBER for a stable `x.y.z` release: major *
 * 1,000,000 + minor * 1,000 + micro. Comparing these numbers orders releases.
 */
export function versionNumber(version: string): number {
  const match = STABLE_VERSION.exec(version);
  const [major, minor, micro] = (match?.slice(1) ?? []).map(Number);
  if (
    major === undefined ||
    minor === undefined ||
    micro === undefined ||
    minor >= 1_000 ||
    micro >= 1_000
  ) {
    throw new Error(`Not a stable libvirt version: ${JSON.stringify(version)}`);
  }
  return major * 1_000_000 + minor * 1_000 + micro;
}

/** Reads and validates the pin file in the package at `root`. */
export function readPin(root: string): LibvirtPin {
  return parsePin(readFileSync(join(root, PIN_FILE), "utf8"));
}

/** Whether `version` is a stable `x.y.z` release libvirt can number. */
function isStableVersion(version: string): boolean {
  try {
    versionNumber(version);
    return true;
  } catch {
    return false;
  }
}

export function parsePin(text: string): LibvirtPin {
  const value: unknown = JSON.parse(text);
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const { version, url, sha256 } = record;
  if (typeof version !== "string" || !isStableVersion(version)) {
    throw new Error("libvirt pin: version must be <major>.<minor>.<micro>");
  }
  if (typeof url !== "string" || !url.startsWith("https://")) {
    throw new Error("libvirt pin: url must be an https URL");
  }
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error("libvirt pin: sha256 must be 64 lower-case hex digits");
  }
  return { version, url, sha256 };
}

const sha256Of = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

export const fetchBytes: Download = async (url) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
};

/**
 * Downloads `url` and checks the bytes against `expectedSha256` when given.
 * Returns the bytes with their SHA-256.
 */
export async function fetchVerified({
  url,
  expectedSha256,
  download = fetchBytes,
}: {
  url: string;
  expectedSha256?: string;
  download?: Download;
}): Promise<{ bytes: Uint8Array; sha256: string }> {
  const bytes = await download(url);
  const sha256 = sha256Of(bytes);
  if (expectedSha256 !== undefined && sha256 !== expectedSha256) {
    throw new Error(
      `SHA-256 mismatch for ${url}: expected ${expectedSha256}, got ${sha256}`,
    );
  }
  return { bytes, sha256 };
}

/** Writes a verified tarball into the cache by rename, so it is never partial. */
export function storeTarball({
  cacheDirectory,
  version,
  bytes,
}: {
  cacheDirectory: string;
  version: string;
  bytes: Uint8Array;
}): string {
  const path = join(cacheDirectory, `libvirt-${version}.tar.xz`);
  mkdirSync(cacheDirectory, { recursive: true });
  const partial = `${path}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, path);
  return path;
}

/** Returns the path of the verified tarball, downloading it when needed. */
export async function ensureTarball({
  pin,
  cacheDirectory,
  download = fetchBytes,
}: {
  pin: LibvirtPin;
  cacheDirectory: string;
  download?: Download;
}): Promise<string> {
  const path = join(cacheDirectory, `libvirt-${pin.version}.tar.xz`);
  if (existsSync(path) && sha256Of(readFileSync(path)) === pin.sha256) {
    return path;
  }
  const { bytes } = await fetchVerified({
    url: pin.url,
    expectedSha256: pin.sha256,
    download,
  });
  return storeTarball({ cacheDirectory, version: pin.version, bytes });
}

const ENVELOPES = [
  "src/rpc/virnetprotocol.x",
  "src/rpc/virkeepaliveprotocol.x",
];
const PROGRAMS = ["src/remote/remote_protocol.x"];

/** Extracts the release and builds libvirt-api.xml, once per version. */
function prepareRelease(
  tarball: string,
  pin: LibvirtPin,
  cacheDirectory: string,
): string {
  const directory = join(cacheDirectory, `libvirt-${pin.version}`);
  const done = join(directory, ".prepared");
  if (existsSync(done) && readFileSync(done, "utf8") === pin.sha256) {
    return directory;
  }
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const top = `libvirt-${pin.version}`;
  execFileSync("tar", [
    "-xJf",
    tarball,
    "-C",
    directory,
    "--strip-components=1",
    `${top}/include`,
    `${top}/src`,
    `${top}/scripts/apibuild.py`,
  ]);
  // apibuild.py reads the configured libvirt-common.h from the build tree.
  const build = join(directory, "build");
  mkdirSync(join(build, "include", "libvirt"), { recursive: true });
  mkdirSync(join(build, "docs"), { recursive: true });
  mkdirSync(join(directory, "docs"), { recursive: true });
  const commonHeader = readFileSync(
    join(directory, "include/libvirt/libvirt-common.h.in"),
    "utf8",
  ).replaceAll("@LIBVIRT_VERSION_NUMBER@", String(versionNumber(pin.version)));
  writeFileSync(join(build, "include/libvirt/libvirt-common.h"), commonHeader);
  execFileSync(
    "python3",
    [
      "-I",
      join(directory, "scripts/apibuild.py"),
      join(directory, "docs"),
      join(build, "docs"),
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  writeFileSync(done, pin.sha256);
  return directory;
}

/** Downloads (or reuses) the pinned release and reads the generator's inputs. */
export async function loadProtocolInputs({
  pin,
  cacheDirectory,
}: {
  pin: LibvirtPin;
  cacheDirectory: string;
}): Promise<ProtocolInputs> {
  const tarball = await ensureTarball({ pin, cacheDirectory });
  const directory = prepareRelease(tarball, pin, cacheDirectory);
  const source = (path: string): ProtocolSource => ({
    file: path.slice(path.lastIndexOf("/") + 1),
    text: readFileSync(join(directory, path), "utf8"),
  });
  return {
    libvirtVersion: pin.version,
    envelopes: ENVELOPES.map(source),
    programs: PROGRAMS.map(source),
    apiXml: readFileSync(join(directory, "build/docs/libvirt-api.xml"), "utf8"),
  };
}
