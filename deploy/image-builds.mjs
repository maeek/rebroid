#!/usr/bin/env node
// Prints one tab-separated line per image: the name compose.yaml runs, the
// context, the Dockerfile and the names of its build arguments with a space
// between them. Arguments limit it to those images, each named as in
// docker-bake.hcl or by a Compose service that runs it.
// docker-bake.hcl lists the images; compose.yaml defines each build. Several
// services can run one image, so the first service with an image's name wins.
// save-docker-images.sh builds from this with any engine, so it does not need
// Buildx bake.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const deployDir = dirname(fileURLToPath(import.meta.url));

const bake = readFileSync(resolve(deployDir, 'docker-bake.hcl'), 'utf8');
const matrix = /image\s*=\s*\[([^\]]*)\]/.exec(bake);
if (!matrix) throw new Error('docker-bake.hcl has no image matrix.');
const allNames = [...matrix[1].matchAll(/"([^"]+)"/g)].map(([, name]) => name);

// compose.yaml tags every image ${REBROID_IMAGE_TAG:-latest}; resolve it as Compose would.
const imageTag = process.env.REBROID_IMAGE_TAG || 'latest';
const compose = parse(
  readFileSync(resolve(deployDir, 'compose.yaml'), 'utf8').replaceAll('${REBROID_IMAGE_TAG:-latest}', imageTag),
);
const composeBuilds = new Map();
const imageOfService = new Map();
for (const [serviceName, service] of Object.entries(compose.services ?? {})) {
  const match = /\/([a-z-]+):[^/]*$/.exec(service.image ?? '');
  if (!match || !service.build) continue;
  imageOfService.set(serviceName, match[1]);
  if (composeBuilds.has(match[1])) continue;
  const build = typeof service.build === 'string' ? { context: service.build } : service.build;
  composeBuilds.set(match[1], { image: service.image, ...build });
}

const requested = new Set();
for (const arg of process.argv.slice(2)) {
  const name = allNames.includes(arg) ? arg : imageOfService.get(arg);
  if (!allNames.includes(name)) {
    const known = [...new Set([...allNames, ...imageOfService.keys()])].sort();
    console.error(`Unknown image "${arg}". Choose from: ${known.join(', ')}.`);
    process.exit(1);
  }
  requested.add(name);
}
const names = requested.size > 0 ? allNames.filter((name) => requested.has(name)) : allNames;

for (const name of names) {
  const build = composeBuilds.get(name);
  if (!build) throw new Error(`No build definition for image ${name}.`);
  const context = resolve(deployDir, build.context);
  const dockerfile = resolve(context, build.dockerfile ?? 'Dockerfile');
  process.stdout.write(`${build.image}\t${context}\t${dockerfile}\t${(build.args ?? []).join(' ')}\n`);
}
