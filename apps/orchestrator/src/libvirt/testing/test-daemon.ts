import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { TcpTestTransport } from './tcp-test-transport';
import { openClient } from '../connection/host-transport';

const run = promisify(execFile);

/**
 * A libvirtd container for the adapter integration script, started from the
 * image `packages/libvirt-rpc` builds (`localhost/rebroid/libvirt-rpc-daemon`).
 * Its TCP listener has no authentication and is published on 127.0.0.1 only.
 * Every container this starts is removed by `stop`.
 */
export interface TestDaemon {
  readonly name: string;
  readonly port: number;
  /** Reaches this daemon's `test:///default`. */
  transport(): TcpTestTransport;
  /** Restarts the container: the daemon goes away and comes back with fresh test-driver state. */
  restart(): Promise<void>;
  /** Stops the daemon without removing it, so the host stays unreachable. */
  pause(): Promise<void>;
  /** Starts a paused daemon again. */
  resume(): Promise<void>;
  stop(): Promise<void>;
}

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set: run the suite with \`pnpm test:libvirt-adapter\``,
    );
  }
  return value;
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

// No authentication, TCP only: the image's own config also wants TLS files.
const daemonScript = [
  `printf 'listen_tcp = 1\\nlisten_tls = 0\\nauth_unix_ro = "none"\\nauth_unix_rw = "none"\\nauth_tcp = "none"\\nlog_outputs = "3:stderr"\\n' > /tmp/libvirtd.conf`,
  'exec libvirtd --listen --config /tmp/libvirtd.conf',
].join(' && ');

/**
 * `label` goes into the container's name (`rebroid-libvirt-adapter-test-<label>-<random>`),
 * so a leftover container can be traced to the suite that started it.
 */
export const startTestDaemon = async (label?: string): Promise<TestDaemon> => {
  const engine = required('LIBVIRT_TEST_CONTAINER_ENGINE');
  const image = required('LIBVIRT_TEST_DAEMON_IMAGE');
  const name = [
    'rebroid-libvirt-adapter-test',
    label,
    randomBytes(4).toString('hex'),
  ]
    .filter(Boolean)
    .join('-');
  const port = await freePort();
  const exec = async (...args: string[]) => (await run(engine, args)).stdout;

  const transport = () => new TcpTestTransport({ host: '127.0.0.1', port });
  const waitUntilReady = async () => {
    const deadline = Date.now() + 60_000;
    let lastError: unknown;
    while (Date.now() < deadline) {
      try {
        const client = await openClient(
          transport(),
          { keepalive: false },
          2_000,
        );
        await client.close();
        return;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    const logs = await exec('logs', name).catch((error: unknown) =>
      String(error),
    );
    throw new Error(`libvirtd did not start:\n${logs}`, { cause: lastError });
  };
  const stop = async () => {
    await run(engine, ['rm', '--force', '--time', '0', name]).catch(
      () => undefined,
    );
  };

  await exec(
    'run',
    '--detach',
    '--name',
    name,
    '--publish',
    `127.0.0.1:${port}:16509`,
    image,
    'sh',
    '-c',
    daemonScript,
  );
  try {
    await waitUntilReady();
  } catch (error) {
    await stop();
    throw error;
  }
  return {
    name,
    port,
    transport,
    restart: async () => {
      await exec('restart', '--time', '0', name);
      await waitUntilReady();
    },
    pause: async () => {
      await exec('stop', '--time', '0', name);
    },
    resume: async () => {
      await exec('start', name);
      await waitUntilReady();
    },
    stop,
  };
};
