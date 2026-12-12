// Runs the orchestrator, the web console and the edge (nginx) in one
// container. Starts them in order, each once the one before is healthy, so web
// finds the secrets the orchestrator writes and nginx finds web's certificate.
// Stop signals go to all of them. When any of them exits, the others are
// stopped and the container exits, so the engine restarts all three together.
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const app = '/usr/local/bin/rebroid-app';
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

const children = new Map();
let stopping = false;
let exitCode = 0;

const stop = (signal = 'SIGTERM') => {
  stopping = true;
  for (const child of children.values()) child.kill(signal);
  if (children.size === 0) process.exit(exitCode);
};

const start = (role) => {
  const child = spawn(app, [role], { stdio: 'inherit' });
  children.set(role, child);
  child.on('exit', (code, signal) => {
    children.delete(role);
    if (!stopping) {
      console.error(`rebroid: ${role} exited (${signal ?? code}); stopping the container.`);
      exitCode = code || 1;
      stop();
    }
    if (children.size === 0) process.exit(exitCode);
  });
};

const healthy = (role) => spawnSync(app, ['health', role], { stdio: 'ignore' }).status === 0;

// Waits as long as it takes: the image's health check reports a slow start,
// and an exit of the role being waited for stops the container.
const waitHealthy = async (role) => {
  while (!stopping && !healthy(role)) await sleep(1000);
};

process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGTERM'));

start('orchestrator');
await waitHealthy('orchestrator');
if (!stopping) start('web');
await waitHealthy('web');
if (!stopping) start('edge');
