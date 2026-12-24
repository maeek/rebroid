#!/usr/bin/env node
// Compares the container images Rebroid offers, which are pinned by digest, with their registry:
// whether the pinned image is still there, whether its tag has a newer one, and which Selkies
// version each of them has, where the image configuration says so. Fails when an image is gone or
// has another Selkies version than the pinned web client. It pulls no image and changes nothing.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const catalogPath =
  "apps/orchestrator/src/container-workspaces/catalog/workspace-images.ts";
const dockerfilePath = "deploy/app/Dockerfile";

/** The tag whose image is pinned. The catalog has only the digest. */
const tags = {
  "linuxserver/chromium": "latest",
  "linuxserver/webtop": "debian-xfce",
};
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

const readPinnedImages = () => {
  const images = [
    ...read(catalogPath).matchAll(
      /repository: '([^']+)',\s*digest:\s*'(sha256:[0-9a-f]{64})'/g,
    ),
  ].map(([, repository, digest]) => ({ repository, digest }));
  if (images.length === 0)
    throw new Error(`No pinned images in ${catalogPath}.`);
  for (const { repository } of images)
    if (!tags[repository])
      throw new Error(`Add the tag of ${repository} to this script.`);
  return images;
};

const request = async (url, headers = {}) => {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(30_000),
  });
  if (response.ok || response.status === 404) return response;
  throw new Error(
    `${new URL(url).host} answered ${response.status} for ${new URL(url).pathname}.`,
  );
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
  /** The image configuration of the platform Rebroid runs on. */
  const configuration = async ({ content }) => {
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
    return response.json();
  };
  return { manifest, configuration };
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

const checkImage = async ({ repository, digest }, clientVersion) => {
  const tag = tags[repository];
  const { manifest, configuration } = await openRepository(repository);
  const versionOf = async (found) =>
    selkiesVersionOf(await configuration(found));
  const [pinned, current] = [await manifest(digest), await manifest(tag)];

  const problems = [];
  if (!pinned)
    problems.push(
      `${repository}: the registry no longer has the pinned image ${digest}.`,
    );
  if (!current) problems.push(`${repository}: the registry has no tag ${tag}.`);
  const pinnedVersion = pinned ? await versionOf(pinned) : unknown;
  const currentVersion = current ? await versionOf(current) : unknown;
  for (const [name, version] of [
    ["the pinned image", pinnedVersion],
    [`the image of ${tag}`, currentVersion],
  ])
    if (version !== unknown && version !== clientVersion)
      problems.push(
        `${repository}: ${name} has Selkies ${version}, and the web client is ${clientVersion}.`,
      );

  const row = {
    Image: `${repository}:${tag}`,
    Pinned: digest.slice(0, 19),
    "In the registry": current?.digest?.slice(0, 19) ?? "none",
    Newer: current && current.digest !== digest ? "yes" : "no",
    "Selkies, pinned": pinnedVersion,
    "Selkies, registry": currentVersion,
    "Selkies, client": clientVersion,
  };
  return { row, problems };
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
  results.push(await checkImage(image, clientVersion));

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
