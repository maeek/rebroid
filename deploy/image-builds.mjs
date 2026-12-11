#!/usr/bin/env node
// Prints one tab-separated line per local image: name, context, Dockerfile.
// docker-bake.hcl lists the images; compose.yaml (or a bake target for images
// Compose does not run) defines each build. save-docker-images.sh builds from
// this with any engine, so it does not need Buildx bake.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const deployDir = dirname(fileURLToPath(import.meta.url));

const bake = readFileSync(resolve(deployDir, 'docker-bake.hcl'), 'utf8');
const matrix = /image\s*=\s*\[([^\]]*)\]/.exec(bake);
if (!matrix) throw new Error('docker-bake.hcl has no image matrix.');
const names = [...matrix[1].matchAll(/"([^"]+)"/g)].map(([, name]) => name);

const compose = parse(readFileSync(resolve(deployDir, 'compose.yaml'), 'utf8'));
const composeBuilds = new Map();
for (const service of Object.values(compose.services ?? {})) {
  const match = /^localhost\/rebroid\/([^:]+):local$/.exec(service.image ?? '');
  if (!match || !service.build || composeBuilds.has(match[1])) continue;
  const build = typeof service.build === 'string' ? { context: service.build } : service.build;
  composeBuilds.set(match[1], build);
}

const bakeTarget = (name) => {
  const block = new RegExp(`target\\s+"${name}"\\s*\\{([^}]*)\\}`).exec(bake);
  if (!block) return undefined;
  const field = (key) => new RegExp(`${key}\\s*=\\s*"([^"]+)"`).exec(block[1])?.[1];
  const context = field('context');
  return context ? { context, dockerfile: field('dockerfile') } : undefined;
};

for (const name of names) {
  const build = composeBuilds.get(name) ?? bakeTarget(name);
  if (!build) throw new Error(`No build definition for image ${name}.`);
  const context = resolve(deployDir, build.context);
  const dockerfile = resolve(context, build.dockerfile ?? 'Dockerfile');
  process.stdout.write(`localhost/rebroid/${name}:local\t${context}\t${dockerfile}\n`);
}
