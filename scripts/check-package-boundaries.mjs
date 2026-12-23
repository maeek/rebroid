import { readFile, readdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const generatedContracts = new Set([
  "@rebroid/display-sidecar-contracts",
  "@rebroid/orchestrator-contracts",
]);
// Packages that exist for a protocol rather than for sharing. Each lists every
// workspace that may consume it.
const standaloneProtocolPackages = new Map([
  ["@rebroid/libvirt-rpc", new Set(["@rebroid/libvirt-adapter"])],
  [
    "@rebroid/rfb",
    new Set(["@rebroid/libvirt-adapter", "rebroid-orchestrator", "rebroid-web"]),
  ],
  [
    "@rebroid/libvirt-adapter",
    new Set(["rebroid-orchestrator", "rebroid-host-agent"]),
  ],
  [
    "@rebroid/engine-adapter",
    new Set(["rebroid-orchestrator", "rebroid-host-agent"]),
  ],
  [
    "@rebroid/agent-protocol",
    new Set([
      "@rebroid/engine-adapter",
      "@rebroid/libvirt-adapter",
      "rebroid-orchestrator",
      "rebroid-host-agent",
    ]),
  ],
]);
const exemptFromConsumerCount = new Set(generatedContracts);

const manifestDirectories = async (directory) =>
  (await readdir(resolve(root, directory), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(root, directory, entry.name));

const readManifests = async (parent) => {
  const manifests = [];
  for (const directory of await manifestDirectories(parent)) {
    try {
      manifests.push({
        directory,
        manifest: JSON.parse(
          await readFile(resolve(directory, "package.json"), "utf8"),
        ),
      });
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw error;
      }
    }
  }
  return manifests;
};

// Each top-level export subpath of a handwritten package, such as
// @rebroid/core/android, is a shared surface that needs its own consumers.
// A standalone protocol package is one surface whatever its subpaths (such
// as @rebroid/libvirt-adapter/contracts): its consumers are checked by name.
const surfacesOf = (manifest) => {
  if (standaloneProtocolPackages.has(manifest.name)) return [manifest.name];
  const domains = Object.entries(manifest.exports ?? {})
    .filter(([key, target]) => target !== null && key !== ".")
    .map(([key]) => key.split("/")[1]);
  return domains.length
    ? [...new Set(domains)].map((domain) => `${manifest.name}/${domain}`)
    : [manifest.name];
};

const packageManifests = await readManifests("packages");
const appManifests = await readManifests("apps");
const appNames = new Set(appManifests.map(({ manifest }) => manifest.name));
const surfaces = new Map(
  packageManifests
    .filter(({ manifest }) => !exemptFromConsumerCount.has(manifest.name))
    .map(({ manifest }) => [
      manifest.name,
      // A standalone library counts as one surface, whatever its subpaths.
      standaloneProtocolPackages.has(manifest.name)
        ? [manifest.name]
        : surfacesOf(manifest),
    ]),
);
const consumers = new Map(
  [...surfaces.values()].flat().map((surface) => [surface, new Set()]),
);

for (const { directory, manifest } of [...appManifests, ...packageManifests]) {
  const remaining = new Set(
    Object.keys(manifest.dependencies ?? {}).flatMap(
      (name) => surfaces.get(name) ?? [],
    ),
  );
  if (!remaining.size) continue;
  const src = resolve(directory, "src");
  for (const file of await readdir(src, { recursive: true })) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || /\.(?:spec|test)\.[^.]+$/.test(file))
      continue;
    if (
      file
        .split(sep)
        .some((part) =>
          ["test", "tests", "__tests__", "__mocks__"].includes(part),
        )
    )
      continue;
    const source = await readFile(resolve(src, file), "utf8");
    const candidates = [...remaining].filter((name) => source.includes(name));
    if (!candidates.length) continue;
    const { importedFiles } = ts.preProcessFile(source, true, true);
    for (const name of candidates) {
      if (
        importedFiles.some(
          ({ fileName }) =>
            fileName === name || fileName.startsWith(name + "/"),
        )
      ) {
        consumers.get(name).add(manifest.name);
        remaining.delete(name);
      }
    }
    if (!remaining.size) break;
  }
}

const failures = [];
for (const { manifest } of packageManifests) {
  if (!manifest.private) {
    failures.push(
      `${manifest.name} must remain private until a publishing policy is approved.`,
    );
  }
  if (!manifest.description) {
    failures.push(`${manifest.name} must describe its ownership and purpose.`);
  }
  if (exemptFromConsumerCount.has(manifest.name)) {
    continue;
  }

  const allowed = standaloneProtocolPackages.get(manifest.name);
  if (allowed) {
    const actual = [...consumers.get(manifest.name)].sort();
    if (!actual.length || actual.some((name) => !allowed.has(name))) {
      failures.push(
        `${manifest.name} may be consumed at runtime only by ${[...allowed].join(", ")}, and by at least one of them; found ${actual.length ? actual.join(", ") : "none"}.`,
      );
    }
    continue;
  }

  for (const surface of surfaces.get(manifest.name)) {
    const count = [...consumers.get(surface)].filter((name) =>
      appNames.has(name),
    ).length;
    if (count < 2) {
      failures.push(
        `${surface} has ${count} runtime app consumer(s); handwritten package surfaces require at least two.`,
      );
    }
  }
}

if (failures.length > 0) {
  throw new Error(`Package boundary check failed:\n- ${failures.join("\n- ")}`);
}

console.log(`Validated ${packageManifests.length} package boundaries.`);
