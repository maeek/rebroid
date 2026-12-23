// Runs the orchestrator, the web console and the edge (nginx) in one
// container. Starts them in order, each once the one before is healthy, so web
// finds the secrets the orchestrator writes and nginx finds web's certificate.
// Stop signals go to all of them; a role still running a minute later is
// killed. When any of them exits, the others are
// stopped and the container exits, so the engine restarts all three together.
//
// A restore scheduled from the console leaves a marker in the backups
// directory. Before starting any role, the supervisor runs that restore with
// `rebroid-app restore --pending`, then starts the roles whatever its result:
// a failed restore has rolled back. The same command rolls back a restore
// that was interrupted, which leaves a journal there. SIGUSR2 restarts every role in place,
// running the same start sequence again; the orchestrator sends it after
// writing the marker and finds this process in REBROID_SUPERVISOR_PID.
//
// Every line the container writes is Pino-shaped JSON naming its `service`, so
// the log viewer can tell the processes apart. The roles write such lines
// themselves; the supervisor passes their output through, adds `service` to a
// JSON line without one and wraps any other line, such as an entrypoint's
// message, nginx's error log or a crash trace, keeping its stream.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { levels, record, tagLine } from './log-lines.mjs';

const app = process.env.REBROID_APP || '/usr/local/bin/rebroid-app';
const backupsDir = process.env.BACKUPS_DIR || '/app/backups';
const restoreMarker = join(backupsDir, 'restore-pending.json');
// Left behind by a restore whose process died half-way; the restore rolls it back.
const restoreJournal = join(backupsDir, 'restore-journal.json');
// Every role starts as root. Web's entrypoint drops to the rebroid user, and
// nginx runs its request workers as that user; neither can open the engine
// socket or read the orchestrator's state. nginx's master stays root because
// only root can open the container's log output.

// The three talk to each other over loopback. Web and the orchestrator listen
// only there; the sidecars reach web through nginx's internal listener.
process.env.WEB_INTERNAL_URL ||= 'http://127.0.0.1:3101';
process.env.ORCHESTRATOR_API_URL ||= 'http://127.0.0.1:4100';
process.env.ORCHESTRATOR_BIND_HOST ||= '127.0.0.1';
// The display sidecar is its own Compose service, not started by the orchestrator.
process.env.DISPLAY_SIDECAR_AUTO_START ||= 'false';
process.env.REBROID_SUPERVISOR_PID = String(process.pid);

// How long a role gets to exit after SIGTERM before it is killed.
const stopGraceMs = Number(process.env.REBROID_STOP_GRACE_MS) || 60_000;

/** The supervisor's own messages. */
const log = (level, msg) =>
  (level >= levels.warn ? process.stderr : process.stdout).write(
    `${record(level, 'supervisor', msg)}\n`,
  );

// Output streams still being read, so an exit can wait for their last lines.
const openOutputs = new Set();

/** Copies a child's stream line by line to the same stream of this process. */
const forward = (input, service, stream) => {
  const output = stream === 'stderr' ? process.stderr : process.stdout;
  const lines = createInterface({ input, crlfDelay: Infinity });
  const closed = new Promise((resolve) => lines.once('close', resolve));
  openOutputs.add(closed);
  void closed.then(() => openOutputs.delete(closed));
  lines.on('line', (line) => {
    if (line) output.write(`${tagLine(line, service, stream)}\n`);
  });
};

/** Waits briefly for the children's last lines; a grandchild may hold a stream open. */
const drainOutputs = () =>
  Promise.race([Promise.all(openOutputs), sleep(2000)]);

const children = new Map();
let exitWaiters = [];
let stopping = false;
let restarting = false;
let exitCode = 0;

const allExited = () =>
  children.size === 0
    ? Promise.resolve()
    : new Promise((resolve) => exitWaiters.push(resolve));

/** Sends SIGTERM to every child, then SIGKILL to those still running after the grace period. */
const stopChildren = async () => {
  for (const child of children.values()) child.kill('SIGTERM');
  const grace = setTimeout(() => {
    for (const [name, child] of children) {
      log(levels.error, `${name} did not stop within ${stopGraceMs} ms; killing it.`);
      child.kill('SIGKILL');
    }
  }, stopGraceMs);
  await allExited();
  clearTimeout(grace);
};

const stop = async () => {
  if (stopping) return;
  stopping = true;
  await stopChildren();
  await drainOutputs();
  process.exit(exitCode);
};

// Read only by the orchestrator, which a restore stands in for. deploy/.env may
// set them, and web must never hold the keyring. Web and nginx's workers run as
// one user, so nginx gets none either.
const orchestratorOnlyVariables = [
  'WORKFLOW_INPUT_ENCRYPTION_KEYS',
  'WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE',
  'FIREWALL_AGENT_SHARED_SECRET',
  'STREAM_RELAY_SHARED_SECRET',
];

const environmentFor = (name) => {
  if (name !== 'web' && name !== 'edge') return process.env;
  const environment = { ...process.env };
  for (const variable of orchestratorOnlyVariables) delete environment[variable];
  return environment;
};

/** Spawns `rebroid-app <args>`; resolves with its exit code. Only roles stop the container when they exit. */
const run = (name, args, { role }) => {
  // nginx reopens /dev/stdout for its already tagged access log. Linux
  // cannot reopen the socket Node creates for 'pipe' (ENXIO).
  const stdout = name === 'edge' ? 'inherit' : 'pipe';
  const child = spawn(app, args, {
    env: environmentFor(name),
    stdio: ['inherit', stdout, 'pipe'],
  });
  if (child.stdout) forward(child.stdout, name, 'stdout');
  forward(child.stderr, name, 'stderr');
  children.set(name, child);
  return new Promise((resolve) => {
    const exited = (code, signal) => {
      if (children.get(name) !== child) return;
      children.delete(name);
      if (role && !stopping && !restarting) {
        log(levels.error, `${name} exited (${signal ?? code}); stopping the container.`);
        exitCode = code || 1;
        void stop();
      }
      if (children.size === 0) {
        const waiters = exitWaiters;
        exitWaiters = [];
        for (const resolveWaiter of waiters) resolveWaiter();
      }
      resolve(code ?? 1);
    };
    child.on('exit', exited);
    child.on('error', (error) => {
      log(levels.error, `could not run ${name}: ${error.message}`);
      exited(1, null);
    });
  });
};

const healthy = (role) => spawnSync(app, ['health', role], { stdio: 'ignore' }).status === 0;

const interrupted = () => stopping || restarting;

// Waits as long as it takes: the image's health check reports a slow start,
// and an exit of the role being waited for stops the container.
const waitHealthy = async (role) => {
  while (!interrupted() && !healthy(role)) await sleep(1000);
};

const startSequence = async () => {
  if (existsSync(restoreMarker) || existsSync(restoreJournal)) {
    log(levels.info, 'applying the scheduled restore before starting.');
    const code = await run('restore', ['restore', '--pending'], { role: false });
    if (code !== 0)
      log(levels.warn, 'the restore did not succeed; starting on the previous state.');
  }
  for (const role of ['orchestrator', 'web', 'edge']) {
    if (interrupted()) return;
    void run(role, [role], { role: true });
    await waitHealthy(role);
  }
};

let sequence = startSequence();

const restart = async () => {
  if (stopping || restarting) return;
  restarting = true;
  log(levels.info, 'restart requested; stopping every role.');
  await stopChildren();
  await sequence;
  restarting = false;
  if (!stopping) sequence = startSequence();
};

process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
process.on('SIGUSR2', () => void restart());
