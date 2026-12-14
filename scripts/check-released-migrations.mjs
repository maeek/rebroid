#!/usr/bin/env node
// Fails when a schema migration that shipped in the latest release tag was edited or removed,
// or when the web schema changed without a new schema version. New migrations and changes
// made since the tag are never flagged. See CONTRIBUTING.md#database-changes.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const orchestratorMigrations = 'apps/orchestrator/src/database/migrations';
const webSchema = 'apps/web/src/server/persistence/schema.ts';
const migrationFile = /^\d+-[\w-]+\.ts$/;

const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const latestReleaseTag = () => {
  try {
    return git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD').trim();
  } catch {
    return null;
  }
};

const tag = process.env.RELEASE_TAG || latestReleaseTag();
if (!tag) {
  if (process.env.CI) {
    console.error('No release tag is reachable from HEAD. Check out with tags and full history.');
    process.exit(1);
  }
  console.log('No release tag is reachable from HEAD; skipping the released migration check.');
  process.exit(0);
}

const failures = [];

const releasedFiles = git('ls-tree', '--name-only', `${tag}:${orchestratorMigrations}`)
  .split('\n')
  .filter((name) => migrationFile.test(name));

for (const name of releasedFiles) {
  const path = `${orchestratorMigrations}/${name}`;
  const current = join(root, path);
  if (!existsSync(current)) {
    failures.push(`${path} shipped in ${tag} and was removed.`);
    continue;
  }
  if (readFileSync(current, 'utf8') !== git('show', `${tag}:${path}`)) {
    failures.push(`${path} shipped in ${tag} and was edited. Add a new migration instead.`);
  }
}

const schemaVersion = (source) => {
  const match = /export const webSchemaVersion = (\d+)/.exec(source);
  if (!match) throw new Error(`${webSchema} does not export a numeric webSchemaVersion.`);
  return Number(match[1]);
};

const releasedSchema = git('show', `${tag}:${webSchema}`);
const currentSchema = readFileSync(join(root, webSchema), 'utf8');
const releasedVersion = schemaVersion(releasedSchema);
const currentVersion = schemaVersion(currentSchema);
if (currentVersion < releasedVersion) {
  failures.push(`${webSchema}: webSchemaVersion ${currentVersion} is lower than ${releasedVersion} in ${tag}.`);
} else if (currentVersion === releasedVersion && currentSchema !== releasedSchema) {
  failures.push(
    `${webSchema} changed since ${tag} without a new webSchemaVersion. Bump it and add a migration step.`,
  );
}

if (failures.length > 0) {
  console.error(`Released schema check against ${tag} failed:\n${failures.map((line) => `- ${line}`).join('\n')}`);
  process.exit(1);
}
console.log(`Released schema check passed against ${tag} (${releasedFiles.length} orchestrator migrations).`);
