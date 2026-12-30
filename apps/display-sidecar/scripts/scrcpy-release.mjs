// Reads and updates the bundled scrcpy release. Plain Node with no
// dependencies, so the update workflow can run it without installing packages.
//
//   node scrcpy-release.mjs current
//   node scrcpy-release.mjs resolve <release.json> [SHA256SUMS.txt]
//   node scrcpy-release.mjs is-newer <candidate> <current>
//   node scrcpy-release.mjs apply <version> <sha256>
//   node scrcpy-release.mjs protocol-diff <compare.json>
//
// Results are printed as JSON. SCRCPY_RELEASE_ROOT overrides the repository root.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export const SCRCPY_FILES = {
  dockerfile: "apps/display-sidecar/Dockerfile",
  notices: "THIRD_PARTY_NOTICES.md",
  config: "apps/display-sidecar/src/modules/shared/sidecar-config.service.ts",
};

// Upstream files that define what the sidecar relies on: server option
// parsing, socket order and stream headers, control and device messages, and
// the reference client that builds the same options and parses the same data.
export const SCRCPY_PROTOCOL_PATHS = [
  "server/src/main/java/com/genymobile/scrcpy/Options.java",
  "server/src/main/java/com/genymobile/scrcpy/Server.java",
  "server/src/main/java/com/genymobile/scrcpy/CleanUp.java",
  "server/src/main/java/com/genymobile/scrcpy/device/DesktopConnection.java",
  "server/src/main/java/com/genymobile/scrcpy/device/Streamer.java",
  "server/src/main/java/com/genymobile/scrcpy/audio/AudioCodec.java",
  "server/src/main/java/com/genymobile/scrcpy/video/VideoCodec.java",
  "server/src/main/java/com/genymobile/scrcpy/control/ControlMessage.java",
  "server/src/main/java/com/genymobile/scrcpy/control/ControlMessageReader.java",
  "server/src/main/java/com/genymobile/scrcpy/control/DeviceMessage.java",
  "server/src/main/java/com/genymobile/scrcpy/control/DeviceMessageWriter.java",
  "app/src/server.c",
  "app/src/server.h",
  "app/src/control_msg.c",
  "app/src/control_msg.h",
  "app/src/device_msg.c",
  "app/src/device_msg.h",
  "app/src/demuxer.c",
];

const DOCKERFILE_VERSION = /^ARG SCRCPY_VERSION=(\S+)$/gm;
const DOCKERFILE_CHECKSUM =
  /^(ADD --checksum=sha256:)([a-f0-9]{64})(\s*\\\s*\n\s*https:\/\/github\.com\/Genymobile\/scrcpy\/releases\/download\/v\$\{SCRCPY_VERSION\}\/scrcpy-linux-x86_64-v\$\{SCRCPY_VERSION\}\.tar\.gz )/gm;
// The entry can span several lines, but the checksum must be in the same list item.
const NOTICE_ENTRY =
  /^- \*\*scrcpy (\S+)\*\*,(?:(?!\n- )[\s\S])*?SHA-256 `([a-f0-9]{64})`/gm;
const CONFIG_DEFAULT = /(environment\.SCRCPY_VERSION \|\| ")([^"]+)(")/g;

/** Returns a validated `X.Y` or `X.Y.Z` version, accepting a leading `v`. */
export function parseVersion(value) {
  const version = String(value ?? "")
    .trim()
    .replace(/^v/, "");
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`Not a stable scrcpy version: ${JSON.stringify(value)}`);
  }
  return version;
}

function parseSha256(value) {
  const sha256 = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^sha256:/, "");
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error(`Not a SHA-256 digest: ${JSON.stringify(value)}`);
  }
  return sha256;
}

/** Compares two versions numerically; a missing patch counts as 0. */
export function compareVersions(left, right) {
  const a = parseVersion(left).split(".").map(Number);
  const b = parseVersion(right).split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

export const linuxArchiveName = (version) =>
  `scrcpy-linux-x86_64-v${parseVersion(version)}.tar.gz`;

function matchOne(text, pattern, description) {
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected one ${description}, found ${matches.length}. Update scrcpy-release.mjs with the new layout.`,
    );
  }
  return matches[0];
}

/** Reads the bundled version and archive checksum from the Dockerfile. */
export function readDockerfileRelease(dockerfile) {
  const version = matchOne(
    dockerfile,
    DOCKERFILE_VERSION,
    "ARG SCRCPY_VERSION default in the Dockerfile",
  )[1];
  const sha256 = matchOne(
    dockerfile,
    DOCKERFILE_CHECKSUM,
    "checksum-verified scrcpy archive ADD in the Dockerfile",
  )[2];
  return { version: parseVersion(version), sha256: parseSha256(sha256) };
}

export function rewriteDockerfile(dockerfile, { version, sha256 }) {
  readDockerfileRelease(dockerfile);
  return dockerfile
    .replace(
      DOCKERFILE_VERSION,
      () => `ARG SCRCPY_VERSION=${parseVersion(version)}`,
    )
    .replace(
      DOCKERFILE_CHECKSUM,
      (_, add, _old, rest) => `${add}${parseSha256(sha256)}${rest}`,
    );
}

export function rewriteNotices(notices, { version, sha256 }) {
  const [entry, oldVersion, oldSha256] = matchOne(
    notices,
    NOTICE_ENTRY,
    "scrcpy entry in THIRD_PARTY_NOTICES.md",
  );
  const updated = entry
    .replace(`**scrcpy ${oldVersion}**`, `**scrcpy ${parseVersion(version)}**`)
    .replace(`\`${oldSha256}\``, `\`${parseSha256(sha256)}\``);
  return notices.replace(entry, () => updated);
}

export function rewriteConfigDefault(source, { version }) {
  matchOne(source, CONFIG_DEFAULT, "SCRCPY_VERSION fallback in the config");
  return source.replace(
    CONFIG_DEFAULT,
    (_, before, _old, after) => `${before}${parseVersion(version)}${after}`,
  );
}

/**
 * Finds the SHA-256 of `fileName` in a `sha256sum` listing or in release
 * notes that list the file with a `SHA-256: <hex>` note below it.
 */
export function findSha256(text, fileName) {
  if (!text) return undefined;
  for (const line of text.split(/\r?\n/)) {
    const listed = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(\S+)$/);
    if (listed && listed[2] === fileName) return listed[1].toLowerCase();
  }
  const at = text.indexOf(fileName);
  if (at === -1) return undefined;
  // Only the note that belongs to this list item: stop at the next item.
  const item = text.slice(at + fileName.length).split(/\n\s*[-*] /)[0];
  return item.match(/SHA-?256:?\W*([a-fA-F0-9]{64})/i)?.[1]?.toLowerCase();
}

/**
 * Resolves the Linux archive of a GitHub release. The checksum must be
 * published by at least two independent sources that agree: the digest
 * GitHub computed for the uploaded asset, the release's SHA256SUMS.txt, and
 * a checksum in the release notes.
 */
export function resolveRelease(release, sums = "") {
  if (release.draft || release.prerelease) {
    throw new Error(`${release.tag_name} is a draft or prerelease.`);
  }
  const version = parseVersion(release.tag_name);
  const archive = linuxArchiveName(version);
  const asset = (release.assets ?? []).find(({ name }) => name === archive);
  if (!asset) throw new Error(`Release ${release.tag_name} has no ${archive}.`);

  const candidates = {
    assetDigest: asset.digest,
    sha256sums: findSha256(sums, archive),
    releaseNotes: findSha256(release.body, archive),
  };
  const sources = Object.fromEntries(
    Object.entries(candidates)
      .filter(([, value]) => value)
      .map(([source, value]) => [source, parseSha256(value)]),
  );
  const values = new Set(Object.values(sources));
  if (values.size > 1) {
    throw new Error(
      `Checksums for ${archive} disagree: ${JSON.stringify(sources)}`,
    );
  }
  if (Object.keys(sources).length < 2) {
    throw new Error(
      `Need two published checksums for ${archive}, found ${JSON.stringify(sources)}.`,
    );
  }
  return {
    version,
    tag: release.tag_name,
    sha256: [...values][0],
    sources: Object.keys(sources),
    archive,
    archiveUrl: asset.browser_download_url,
    releaseUrl: release.html_url,
  };
}

/** Lists the protocol files a GitHub compare response touches. */
export function protocolChanges(compare) {
  const watched = new Set(SCRCPY_PROTOCOL_PATHS);
  const files = (compare.files ?? [])
    .filter(
      ({ filename, previous_filename: previous }) =>
        watched.has(filename) || watched.has(previous),
    )
    .map(({ filename, status, additions, deletions }) => ({
      filename,
      status,
      additions,
      deletions,
    }));
  // The compare API lists at most 300 files; a longer list may hide changes.
  const truncated = (compare.files ?? []).length >= 300;
  return { changed: files.length > 0 || truncated, truncated, files };
}

function repositoryRoot() {
  return resolve(
    process.env.SCRCPY_RELEASE_ROOT ||
      fileURLToPath(new URL("../../..", import.meta.url)),
  );
}

function readRepositoryFile(root, path) {
  return readFileSync(join(root, path), "utf8");
}

export function applyRelease(root, target) {
  const release = {
    version: parseVersion(target.version),
    sha256: parseSha256(target.sha256),
  };
  const updates = [
    [SCRCPY_FILES.dockerfile, rewriteDockerfile],
    [SCRCPY_FILES.notices, rewriteNotices],
    [SCRCPY_FILES.config, rewriteConfigDefault],
  ].map(([path, rewrite]) => [
    path,
    rewrite(readRepositoryFile(root, path), release),
  ]);
  // Every file is rewritten in memory first, so a layout change writes nothing.
  for (const [path, text] of updates) writeFileSync(join(root, path), text);
  return { ...release, files: updates.map(([path]) => path) };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function main([command, ...args]) {
  const root = repositoryRoot();
  switch (command) {
    case "current":
      return readDockerfileRelease(
        readRepositoryFile(root, SCRCPY_FILES.dockerfile),
      );
    case "resolve":
      return resolveRelease(
        readJson(args[0]),
        args[1] ? readFileSync(args[1], "utf8") : "",
      );
    case "is-newer":
      return { newer: compareVersions(args[0], args[1]) > 0 };
    case "apply":
      return applyRelease(root, { version: args[0], sha256: args[1] });
    case "protocol-diff":
      return protocolChanges(readJson(args[0]));
    default:
      throw new Error(
        "Usage: scrcpy-release.mjs current | resolve <release.json> [SHA256SUMS.txt] | is-newer <candidate> <current> | apply <version> <sha256> | protocol-diff <compare.json>",
      );
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2))));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
