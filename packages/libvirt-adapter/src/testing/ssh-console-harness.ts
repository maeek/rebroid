import { readFileSync } from 'node:fs';
import { Client, type ConnectConfig } from 'ssh2';
import type { HostId } from '../contracts/libvirt-host';
import {
  createSshLibvirt,
  type SshLibvirtHost,
} from '../ssh/create-ssh-libvirt';
import { SshHostTransport, type SshHostKeys } from '../ssh/ssh-host-transport';
import { startConsoleHarness, type ConsoleHarness } from './console-harness';
import { until } from './until';

const AUTHORIZED_KEYS = '/etc/rebroid-console/authorized_keys';
const VARIANT_SSHD_CONFIG = '/etc/ssh/sshd_config.d/20-console-variant.conf';

/** The daemon container's own sshd, in the network it shares with this process. */
const sshd = { address: '127.0.0.1', port: 22, username: 'root' };

const harnessKey = () =>
  readFileSync(
    process.env.CONSOLE_HARNESS_SSH_KEY ?? '/run/console-ssh/id_ed25519',
    'utf8',
  );

/** How a plain client logs in: the container is made for this run, so any host key will do. */
export const sshLogin = (privateKey: string): ConnectConfig => ({
  host: sshd.address,
  port: sshd.port,
  username: sshd.username,
  privateKey,
  hostVerifier: () => true,
});

/** Known after the first connection: sshd penalises an address whose connections end before the login. */
let hostKey: string | null = null;

const keysOf = (privateKey: string): SshHostKeys => ({
  pinnedFingerprint: hostKey,
  pin: async (fingerprint) => (hostKey = fingerprint),
  presented: () => undefined,
  stored: async () => ({ current: 'harness', pending: null }),
  open: () => privateKey,
  promote: async () => undefined,
});

/** Runs a command in the daemon container as root. */
const sshExec = (command: string, stdin = ''): Promise<string> =>
  new Promise((resolve, reject) => {
    const client = new Client();
    client.once('error', reject);
    client.once('ready', () => {
      client.exec(command, (error, channel) => {
        if (error) {
          client.end();
          reject(error);
          return;
        }
        let stdout = '';
        let stderr = '';
        channel.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
        channel.stderr.on(
          'data',
          (chunk: Buffer) => (stderr += chunk.toString()),
        );
        channel.once('close', (code: number) => {
          client.end();
          if (code === 0) resolve(stdout);
          else reject(new Error(`${command} failed (${code}): ${stderr}`));
        });
        channel.end(stdin);
      });
    });
    client.connect(sshLogin(harnessKey()));
  });

export interface SshConsoleHarness extends ConsoleHarness {
  /** Connects to the daemon over SSH; with the harness' own key by default. */
  startSshHost(hostId: HostId, privateKey?: string): Promise<SshLibvirtHost>;
  /** An SSH session for channels, as the consoles of a host open it. */
  openSession(privateKey: string): ReturnType<SshHostTransport['openSession']>;
  /**
   * Replaces `authorized_keys` with the harness' own line plus `lines`. sshd
   * reads the file for every login, so nothing needs a restart.
   */
  setAuthorizedKeys(lines: readonly string[]): Promise<void>;
  /**
   * Adds `config` to sshd (`null` removes it), after the harness' own file,
   * and makes sshd read its configuration again.
   */
  setSshdConfig(config: string | null): Promise<void>;
}

/** The console harness with the daemon's sshd, so the same machines are reached over SSH too. */
export const startSshConsoleHarness = async (): Promise<SshConsoleHarness> => {
  const harness = await startConsoleHarness();
  const hosts: SshLibvirtHost[] = [];
  const originalKeys = await sshExec(`cat ${AUTHORIZED_KEYS}`);
  const setAuthorizedKeys = async (lines: readonly string[]) => {
    await sshExec(
      `cat > ${AUTHORIZED_KEYS}`,
      `${originalKeys.trimEnd()}\n${lines.join('\n')}\n`,
    );
  };
  const setSshdConfig = async (config: string | null) => {
    if (config === null) await sshExec(`rm -f ${VARIANT_SSHD_CONFIG}`);
    else await sshExec(`cat > ${VARIANT_SSHD_CONFIG}`, config);
    await sshExec('sshd -t && kill -HUP "$(cat /run/sshd.pid)"');
    // sshd executes itself again: give it a moment before the next login.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  };
  return {
    ...harness,
    startSshHost: async (hostId, privateKey = harnessKey()) => {
      const host = createSshLibvirt({
        hostId,
        address: sshd,
        keys: keysOf(privateKey),
      });
      hosts.push(host);
      host.start();
      await until(
        `host ${hostId} to connect`,
        () => host.state().state === 'connected',
        60_000,
      );
      return host;
    },
    openSession: (privateKey) =>
      new SshHostTransport(sshd, keysOf(privateKey)).openSession(
        new AbortController().signal,
      ),
    setAuthorizedKeys,
    setSshdConfig,
    dispose: async () => {
      await Promise.all(hosts.map((host) => host.stop()));
      await setAuthorizedKeys([]).catch(() => undefined);
      await setSshdConfig(null).catch(() => undefined);
      await harness.dispose();
    },
  };
};
