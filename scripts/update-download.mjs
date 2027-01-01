#!/usr/bin/env node
// Moves a release archive that the images download to another version: downloads it, and writes the
// version and the SHA-256 of what came to every file that names them. Needs no dependencies.
//   node scripts/update-download.mjs ffmpeg|selkies [version]
// Without a version it takes the newest release. scrcpy has apps/display-sidecar/scripts/scrcpy-release.mjs.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const versionPattern = /^\d+(?:\.\d+){1,2}$/;

const get = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  return response;
};

const newest = (versions) =>
  versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);

const downloads = {
  ffmpeg: {
    dockerfiles: [
      "deploy/app/Dockerfile",
      "apps/host-agent/Dockerfile",
      "packages/libvirt-adapter/integration/console/runner.Dockerfile",
    ],
    url: (version) => `https://ffmpeg.org/releases/ffmpeg-${version}.tar.xz`,
    latest: async () => {
      const page = await (await get("https://ffmpeg.org/releases/")).text();
      const names = page.matchAll(/"ffmpeg-(\d+(?:\.\d+)+)\.tar\.xz"/g);
      return newest([...names].map(([, version]) => version));
    },
    next: "Build the app image, which compiles it, and watch a virtual machine's console.",
  },
  selkies: {
    dockerfiles: ["deploy/app/Dockerfile"],
    url: (version) =>
      `https://github.com/selkies-project/selkies/releases/download/${version}/selkies-${version}.tar.gz`,
    latest: async () => {
      const release = await get(
        "https://api.github.com/repos/selkies-project/selkies/releases/latest",
      );
      return (await release.json()).tag_name;
    },
    // The orchestrator refuses a workspace image with another version.
    alsoNamedIn: {
      path: "apps/orchestrator/src/container-workspaces/catalog/workspace-images.ts",
      pattern: /(?<=^export const selkiesClientVersion = ')[^']+(?=';$)/m,
    },
    next: "The workspace images must have the same version: run node scripts/check-workspace-images.mjs --write.",
  },
};

const replaceOnce = (text, pattern, value, where) => {
  if (!pattern.test(text)) throw new Error(`${where} has no ${pattern}.`);
  return text.replace(pattern, () => value);
};

const [name, wanted] = process.argv.slice(2);
if (!Object.hasOwn(downloads, name ?? "")) {
  console.error("Usage: update-download.mjs ffmpeg|selkies [version]");
  process.exit(1);
}
const download = downloads[name];
const read = (path) => readFileSync(join(root, path), "utf8");
const argument = (suffix) =>
  new RegExp(`(?<=^ARG ${name.toUpperCase()}_${suffix}=)\\S+$`, "m");

const [current] = argument("VERSION").exec(read(download.dockerfiles[0]));
const [currentSha256] = argument("SHA256").exec(read(download.dockerfiles[0]));
const version = wanted ?? (await download.latest());
if (!versionPattern.test(version ?? ""))
  throw new Error(`Not a release version: ${version}`);
if (version === current) {
  console.log(`${name} is at ${current} already.`);
  process.exit();
}

const archive = Buffer.from(
  await (await get(download.url(version))).arrayBuffer(),
);
const sha256 = createHash("sha256").update(archive).digest("hex");

// Every file is changed in memory first, so a file with another layout leaves all of them alone.
const updates = download.dockerfiles.map((path) => [
  path,
  replaceOnce(
    replaceOnce(read(path), argument("VERSION"), version, path),
    argument("SHA256"),
    sha256,
    path,
  ),
]);
const notices = "THIRD_PARTY_NOTICES.md";
const entry = read(notices)
  .split(/\n(?=- |\n)/)
  .find((text) => text.includes(currentSha256));
if (!entry) throw new Error(`${notices} has no entry with ${currentSha256}.`);
updates.push([
  notices,
  read(notices).replace(entry, () =>
    entry.replaceAll(current, version).replace(currentSha256, sha256),
  ),
]);
if (download.alsoNamedIn) {
  const { path, pattern } = download.alsoNamedIn;
  updates.push([path, replaceOnce(read(path), pattern, version, path)]);
}
for (const [path, text] of updates) writeFileSync(join(root, path), text);

console.log(`${name} ${current} -> ${version}, SHA-256 ${sha256}`);
for (const [path] of updates) console.log(`  ${path}`);
console.log(download.next);
