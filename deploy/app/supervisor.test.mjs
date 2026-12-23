// Runs the supervisor against a fake `rebroid-app` that records each call.
// Run with `node --test deploy/app/supervisor.test.mjs`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const supervisor = fileURLToPath(new URL('./supervisor.mjs', import.meta.url));

// Roles run until SIGTERM; health probes pass; the restore exits with
// FAKE_RESTORE_EXIT after removing the marker, as the real one does.
const fakeApp = `#!/usr/bin/env node
import { appendFileSync, fstatSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [command, ...args] = process.argv.slice(2);
const log = (line) => appendFileSync(process.env.FAKE_LOG, line + '\\n');
if (command === 'health') process.exit(0);
if (command === 'edge' && process.env.FAKE_EDGE_LOGS) {
  // Linux nginx opens /dev/stdout by path. Other platforms may duplicate
  // even a socket when opening that path, so check the descriptor directly.
  const access = '{"service":"edge","level":20,"msg":"request completed"}\\n';
  if (process.platform === 'linux') appendFileSync('/dev/stdout', access);
  else if (fstatSync(1).isFile()) appendFileSync(1, access);
  else throw new Error('nginx cannot reopen a socket as /dev/stdout');
  process.stderr.write('2026/12/14 22:25:16 [error] 23#23: upstream unavailable\\n');
}
if (process.env.FAKE_ENV_DIR)
  writeFileSync(join(process.env.FAKE_ENV_DIR, command + '.env.json'), JSON.stringify(process.env));
log([command, ...args].join(' ') + ' supervisor=' + process.env.REBROID_SUPERVISOR_PID);
if (process.env.FAKE_OUTPUT_ROLE === command) {
  process.stdout.write('plain ' + command + '\\n');
  process.stdout.write('{"level":30,"service":"own","msg":"json"}\\n');
  process.stderr.write('problem ' + command + '\\n');
}
if (command === 'restore') {
  rmSync(join(process.env.BACKUPS_DIR, 'restore-pending.json'), { force: true });
  rmSync(join(process.env.BACKUPS_DIR, 'restore-journal.json'), { force: true });
  process.exit(Number(process.env.FAKE_RESTORE_EXIT || 0));
}
process.on('SIGTERM', () => {
  if (process.env.FAKE_IGNORE_TERM_ROLE === command) { log('ignored SIGTERM ' + command); return; }
  log('stopped ' + command);
  process.exit(0);
});
if (process.env.FAKE_EXIT_ROLE === command) setTimeout(() => process.exit(3), 200);
setInterval(() => {}, 1000);
`;

let directory;
let logPath;
let backupsDir;
let child;

const marker = () => join(backupsDir, 'restore-pending.json');
const writeMarker = () => writeFile(marker(), '{"preflightId":"p1"}');

const lines = async () =>
  (await readFile(logPath, 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace(/ supervisor=\d+$/, ''));

const waitFor = async (predicate, timeoutMs = 10_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = await lines();
    if (predicate(current)) return current;
    await sleep(50);
  }
  assert.fail(`Timed out; the fake app saw: ${JSON.stringify(await lines())}`);
};

const startSupervisor = (env = {}, stdout = 'ignore') => {
  child = spawn(process.execPath, [supervisor], {
    env: {
      PATH: process.env.PATH,
      REBROID_APP: join(directory, 'rebroid-app'),
      BACKUPS_DIR: backupsDir,
      FAKE_LOG: logPath,
      ...env,
    },
    stdio: ['ignore', stdout, 'pipe'],
  });
  child.exited = new Promise((resolve) =>
    child.on('exit', (code, signal) => resolve({ code, signal })),
  );
  return child;
};

const started = (current, roles) =>
  roles.every((role) => current.includes(role));

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-supervisor-'));
  logPath = join(directory, 'calls.log');
  backupsDir = directory;
  await writeFile(join(directory, 'rebroid-app'), fakeApp);
  await chmod(join(directory, 'rebroid-app'), 0o755);
});

afterEach(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    await child.exited;
  }
  await rm(directory, { recursive: true, force: true });
});

test('starts the roles in order without a pending restore', async () => {
  startSupervisor();

  const current = await waitFor((calls) => calls.includes('edge'));

  assert.deepEqual(current, ['orchestrator', 'web', 'edge']);
});

test('keeps the variables of the orchestrator from web and nginx', async () => {
  await writeMarker();
  const orchestratorOnly = {
    WORKFLOW_INPUT_ENCRYPTION_KEYS: 'keyring',
    WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE: '/run/keyring',
    FIREWALL_AGENT_SHARED_SECRET: 'firewall',
    STREAM_RELAY_SHARED_SECRET: 'relay',
  };
  const shared = {
    ORCHESTRATOR_SHARED_SECRET: 'shared',
    EXTERNAL_ADB_BROKER_SECRET: 'broker',
  };
  startSupervisor({ ...orchestratorOnly, ...shared, FAKE_ENV_DIR: directory });

  await waitFor((calls) => calls.includes('edge'));

  const environmentOf = async (role) =>
    JSON.parse(await readFile(join(directory, `${role}.env.json`), 'utf8'));
  for (const role of ['web', 'edge']) {
    const environment = await environmentOf(role);
    for (const variable of Object.keys(orchestratorOnly))
      assert.equal(variable in environment, false, `${role} has ${variable}`);
    for (const [variable, value] of Object.entries(shared))
      assert.equal(environment[variable], value);
  }
  for (const role of ['restore', 'orchestrator']) {
    const environment = await environmentOf(role);
    for (const [variable, value] of Object.entries(orchestratorOnly))
      assert.equal(environment[variable], value);
  }
});

test('runs a pending restore before any role and tells the roles its PID', async () => {
  await writeMarker();
  startSupervisor();

  await waitFor((calls) => calls.includes('edge'));

  assert.deepEqual(await lines(), [
    'restore --pending',
    'orchestrator',
    'web',
    'edge',
  ]);
  const raw = await readFile(logPath, 'utf8');
  for (const line of raw.trim().split('\n'))
    assert.match(line, new RegExp(` supervisor=${child.pid}$`));
});

test('rolls back an interrupted restore before any role', async () => {
  await writeFile(join(backupsDir, 'restore-journal.json'), '{}');
  startSupervisor();

  await waitFor((calls) => calls.includes('edge'));

  assert.deepEqual(await lines(), [
    'restore --pending',
    'orchestrator',
    'web',
    'edge',
  ]);
});

test('starts the roles on the rolled-back state when the restore fails', async () => {
  await writeMarker();
  startSupervisor({ FAKE_RESTORE_EXIT: '1' });

  const current = await waitFor((calls) => calls.includes('edge'));

  assert.deepEqual(current, ['restore --pending', 'orchestrator', 'web', 'edge']);
});

test('restarts every role in place on SIGUSR2, applying a restore scheduled meanwhile', async () => {
  startSupervisor();
  await waitFor((calls) => calls.includes('edge'));
  await writeMarker();

  child.kill('SIGUSR2');

  const current = await waitFor(
    (calls) => calls.filter((call) => call === 'edge').length === 2,
  );
  const restart = current.slice(3);
  assert.deepEqual(
    restart.slice(0, 3).sort(),
    ['stopped edge', 'stopped orchestrator', 'stopped web'],
  );
  assert.deepEqual(restart.slice(3), [
    'restore --pending',
    'orchestrator',
    'web',
    'edge',
  ]);
  assert.equal(child.exitCode, null);
});

test('kills a role that ignores SIGTERM after the grace period when restarting', async () => {
  startSupervisor({
    FAKE_IGNORE_TERM_ROLE: 'web',
    REBROID_STOP_GRACE_MS: '300',
  });
  await waitFor((calls) => calls.includes('edge'));

  child.kill('SIGUSR2');

  const current = await waitFor(
    (calls) => calls.filter((call) => call === 'edge').length === 2,
  );
  const restart = current.slice(3);
  assert.deepEqual(
    restart.slice(0, 3).sort(),
    ['ignored SIGTERM web', 'stopped edge', 'stopped orchestrator'],
  );
  assert.deepEqual(restart.slice(3), ['orchestrator', 'web', 'edge']);
  assert.equal(child.exitCode, null);
});

test('stops every role and exits on SIGTERM', async () => {
  startSupervisor();
  await waitFor((calls) => started(calls, ['orchestrator', 'web', 'edge']));

  child.kill('SIGTERM');

  assert.deepEqual(await child.exited, { code: 0, signal: null });
  assert.ok(
    started(await lines(), [
      'stopped orchestrator',
      'stopped web',
      'stopped edge',
    ]),
  );
});

test('stops the container when a role exits on its own', async () => {
  startSupervisor({ FAKE_EXIT_ROLE: 'web' });

  assert.deepEqual(await child.exited, { code: 3, signal: null });
  assert.ok((await lines()).includes('stopped orchestrator'));
});

test('writes every line of a role as JSON naming its service, on its own stream', async () => {
  startSupervisor({ FAKE_OUTPUT_ROLE: 'web' }, 'pipe');
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => (output.stdout += chunk));
  child.stderr.on('data', (chunk) => (output.stderr += chunk));
  await waitFor((calls) => calls.includes('edge'));

  child.kill('SIGTERM');
  await child.exited;

  const records = (text) => text.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(
    records(output.stdout).map(({ level, service, msg }) => ({ level, service, msg })),
    [
      { level: 30, service: 'web', msg: 'plain web' },
      { level: 30, service: 'own', msg: 'json' },
    ],
  );
  assert.deepEqual(
    records(output.stderr).map(({ level, service, msg }) => ({ level, service, msg })),
    [{ level: 40, service: 'web', msg: 'problem web' }],
  );
});

test('nginx can open its access log and still send errors through the supervisor', async () => {
  const path = join(directory, 'access.log');
  const stdout = await open(path, 'a');
  try {
    startSupervisor({ FAKE_EDGE_LOGS: '1' }, stdout.fd);
  } finally {
    await stdout.close();
  }
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  await waitFor((calls) => calls.includes('edge') || child.exitCode !== null);
  assert.equal(child.exitCode, null, stderr);
  child.kill('SIGTERM');
  await child.exited;

  const config = await readFile(new URL('../edge/nginx.conf.template', import.meta.url), 'utf8');
  assert.match(config, /error_log stderr warn;/);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).service, 'edge');
  const error = JSON.parse(stderr);
  assert.equal(error.service, 'edge');
  assert.equal(error.level, 50);
});

test('writes its own messages as JSON from the supervisor service', async () => {
  startSupervisor({ FAKE_EXIT_ROLE: 'web' });
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));

  await child.exited;

  const exited = stderr
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .find(({ msg }) => msg.startsWith('web exited'));
  assert.deepEqual(
    { level: exited.level, service: exited.service },
    { level: 50, service: 'supervisor' },
  );
});
