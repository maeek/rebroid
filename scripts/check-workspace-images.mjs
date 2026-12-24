#!/usr/bin/env node
// Compares the container images Rebroid offers, which are pinned by digest, with their registry:
// whether the pinned image is still there, whether its tag has a newer one, and which Selkies
// version each of them has, where the image configuration says so. Fails when an image is gone or
// has another Selkies version than the pinned web client. It pulls no image. With --write it pins
// the newest image of every tag that has the client's Selkies version; without it, it changes nothing.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

const root = join(import.meta.dirname, "..");
const catalogPath =
  "apps/orchestrator/src/container-workspaces/catalog/workspace-images.ts";
const dockerfilePath = "deploy/app/Dockerfile";

const platform = { os: "linux", architecture: "amd64" };
const manifestTypes = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");
const unknown = "unknown";

const read = (path) => readFileSync(join(root, path), "utf8");

const readClientVersion = () => {
  const [, version] =
    /\/selkies-project\/selkies\/releases\/download\/([\d.]+)\/selkies-\1\.tar\.gz /.exec(
      read(dockerfilePath),
    ) ?? [];
  if (!version)
    throw new Error(`No pinned Selkies client in ${dockerfilePath}.`);
  return version;
};

const entryPattern =
  /repository: '([^']+)',\s*tag: '([^']+)',\s*digest:\s*'(sha256:[0-9a-f]{64})',\s*pinnedOn: '([^']+)',\s*selkiesVersion: '[^']+',\s*downloadMb: (\d+)/g;

const readPinnedImages = () => {
  const catalog = read(catalogPath);
  const images = [...catalog.matchAll(entryPattern)].map(
    ([entry, repository, tag, digest, pinnedOn, downloadMb]) => ({
      entry,
      repository,
      tag,
      digest,
      pinnedOn,
      downloadMb,
    }),
  );
  if (
    images.length === 0 ||
    images.length !== catalog.match(/^ {4}repository: /gm)?.length
  )
    throw new Error(`Cannot read every pinned image in ${catalogPath}.`);
  return images;
};

const requestOnce = async (url, headers) => {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(30_000),
  });
  if (response.ok || response.status === 404) return response;
  throw new Error(
    `${new URL(url).host} answered ${response.status} for ${new URL(url).pathname}.`,
  );
};

const request = async (url, headers = {}) => {
  for (const seconds of [2, 10])
    try {
      return await requestOnce(url, headers);
    } catch {
      await setTimeout(seconds * 1000);
    }
  return requestOnce(url, headers);
};

/** Reads one repository of Docker Hub without an account. */
const openRepository = async (repository) => {
  const login = await request(
    `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`,
  );
  const { token } = await login.json();
  if (!token) throw new Error(`Docker Hub gave no access to ${repository}.`);
  const get = (path, accept) =>
    request(`https://registry-1.docker.io/v2/${repository}/${path}`, {
      authorization: `Bearer ${token}`,
      accept,
    });
  /** The manifest of a tag or digest with its own digest, or null when the registry has none. */
  const manifest = async (reference) => {
    const response = await get(`manifests/${reference}`, manifestTypes);
    if (response.status === 404) return null;
    return {
      digest: response.headers.get("docker-content-digest"),
      content: await response.json(),
    };
  };
  /** The configuration and download size of the image for the platform Rebroid runs on. */
  const inspect = async ({ content }) => {
    let image = content;
    if (content.manifests) {
      const entry = content.manifests.find(
        ({ platform: offered }) =>
          offered?.os === platform.os &&
          offered.architecture === platform.architecture,
      );
      const found = entry && (await manifest(entry.digest));
      if (!found)
        throw new Error(
          `${repository} has no image for ${platform.os}/${platform.architecture}.`,
        );
      image = found.content;
    }
    const response = await get(`blobs/${image.config.digest}`, "*/*");
    if (response.status === 404)
      throw new Error(`${repository} has no image configuration.`);
    const bytes = image.layers.reduce((sum, { size }) => sum + size, 0);
    return {
      selkiesVersion: selkiesVersionOf(await response.json()),
      downloadMb: Math.round(bytes / 1e6),
    };
  };
  return { manifest, inspect };
};

/** From a variable, a label or a build step that names a Selkies release. Not every image has one. */
const selkiesVersionOf = ({ config = {}, history = [] }) => {
  const texts = [
    ...(config.Env ?? []),
    ...Object.entries(config.Labels ?? {}).map(
      ([name, value]) => `${name}=${value}`,
    ),
    ...history.map((step) => step.created_by ?? ""),
  ];
  for (const text of texts) {
    const [, version] =
      /selkies[^\s=]*[=/-]v?(\d+\.\d+\.\d+)\b/i.exec(text) ?? [];
    if (version) return version;
  }
  return unknown;
};

const checkImage = async (image, clientVersion) => {
  const { repository, tag, digest } = image;
  const { manifest, inspect } = await openRepository(repository);
  const [pinned, current] = [await manifest(digest), await manifest(tag)];
  const missing = { selkiesVersion: unknown };
  const pinnedImage = pinned ? await inspect(pinned) : missing;
  const newer = current !== null && current.digest !== digest;
  let currentImage = current ? pinnedImage : missing;
  if (newer) currentImage = await inspect(current);
  const pinnedVersion = pinnedImage.selkiesVersion;
  const currentVersion = currentImage.selkiesVersion;

  const problems = [];
  if (!pinned)
    problems.push(
      `${repository}:${tag}: the registry no longer has the pinned image ${digest}.`,
    );
  if (!current) problems.push(`${repository}: the registry has no tag ${tag}.`);
  for (const [name, version] of [
    ["the pinned image", pinnedVersion],
    [`the image of ${tag}`, currentVersion],
  ])
    if (version !== unknown && version !== clientVersion)
      problems.push(
        `${repository}:${tag}: ${name} has Selkies ${version}, and the web client is ${clientVersion}.`,
      );

  const row = {
    Image: `${repository}:${tag}`,
    Pinned: digest.slice(0, 19),
    "In the registry": current?.digest?.slice(0, 19) ?? "none",
    Newer: newer ? "yes" : "no",
    "Selkies, pinned": pinnedVersion,
    "Selkies, registry": currentVersion,
    "Selkies, client": clientVersion,
  };
  const update =
    newer && currentVersion === clientVersion
      ? { ...image, digest: current.digest, ...currentImage }
      : null;
  return { row, problems, update };
};

/** Pins the newer images in the catalog. */
const writeUpdates = (updates) => {
  let catalog = read(catalogPath);
  const today = new Date().toISOString().slice(0, 10);
  for (const { entry, digest, downloadMb, selkiesVersion } of updates)
    catalog = catalog.replace(
      entry,
      entry
        .replace(/sha256:[0-9a-f]{64}/, digest)
        .replace(/pinnedOn: '[^']+'/, `pinnedOn: '${today}'`)
        .replace(
          /selkiesVersion: '[^']+'/,
          `selkiesVersion: '${selkiesVersion}'`,
        )
        .replace(/downloadMb: \d+/, `downloadMb: ${downloadMb}`),
    );
  writeFileSync(join(root, catalogPath), catalog);
};

const markdownTable = (rows) => {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const names = Object.keys(rows[0]);
  return [
    line(names),
    line(names.map(() => "---")),
    ...rows.map((row) => line(Object.values(row))),
  ].join("\n");
};

const clientVersion = readClientVersion();
const results = [];
for (const image of readPinnedImages())
  try {
    results.push(await checkImage(image, clientVersion));
  } catch (error) {
    const name = `${image.repository}:${image.tag}`;
    results.push({
      row: {
        Image: name,
        Pinned: image.digest.slice(0, 19),
        "In the registry": unknown,
        Newer: unknown,
        "Selkies, pinned": unknown,
        "Selkies, registry": unknown,
        "Selkies, client": clientVersion,
      },
      problems: [`${name}: ${error.message}`],
      update: null,
    });
  }
if (process.argv.includes("--write")) {
  const updates = results.flatMap(({ update }) => update ?? []);
  writeUpdates(updates);
  // What was wrong with a replaced image is settled.
  for (const result of results) if (result.update) result.problems = [];
  console.log(`Pinned ${updates.length} newer images.`);
}

const table = markdownTable(results.map(({ row }) => row));
const problems = results.flatMap((result) => result.problems);
console.log(table);
for (const problem of problems) console.error(problem);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `${[table, ...problems].join("\n\n")}\n`,
  );
if (problems.length > 0) process.exitCode = 1;
