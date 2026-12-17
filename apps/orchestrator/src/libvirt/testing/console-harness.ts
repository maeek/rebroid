import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'ssh2';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { defaultHostTransports } from '../connection/host-transport';
import { noHostMetrics } from '../connection/libvirt-metrics';
import type { SshHostTransportDependencies } from '../connection/ssh-host-transport';
import { LibvirtConsoleService } from '../console/libvirt-console.service';
import { SshConsoleSessions } from '../console/ssh-console-sessions';
import type { HostState } from '../contracts/libvirt-host';
import { HostKeyPins } from '../hosts/host-key-pins';
import { HostPrivateKeys } from '../hosts/host-private-keys';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { LibvirtMachineLifecycleService } from '../lifecycle/libvirt-machine-lifecycle.service';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import type {
  ConsoleContractSpec,
  ConsoleContractWorld,
} from './console-contract';

/**
 * Seam 2 of the console: the real `LibvirtConsoleService`, host registry and
 * lifecycle service on a libvirtd with the QEMU driver (TCG, no KVM) in another
 * container. The runner (this process) shares the daemon's network and its
 * `/var/run/libvirt` and `/var/lib/libvirt/qemu` volumes, as the deployment
 * mounts them. `pnpm test:console-integration` starts both containers.
 */

/** The guest the daemon image ships: a Debian kernel and a busybox initramfs. */
const GUEST_KERNEL = '/opt/console-guest/vmlinuz';
const GUEST_INITRD = '/opt/console-guest/initrd.img';
const GUEST_CMDLINE = 'console=tty0 loglevel=0 vt.global_cursor_default=0';

const HOST_ID = 'console-local';
/** The daemon's own sshd as a remote host, with the harness key. */
const SSH_HOST_ID = 'console-ssh';
const VARIANT_HOST_ID = 'console-ssh-variant';
const AUTHORIZED_KEYS = '/etc/rebroid-console/authorized_keys';
const VARIANT_SSHD_CONFIG = '/etc/ssh/sshd_config.d/20-console-variant.conf';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set: run the suite with \`pnpm test:console-integration\``,
    );
  }
  return value;
};

const graphicsXml = (spec: ConsoleContractSpec): string => {
  const password = spec.password ? ` passwd='${spec.password}'` : '';
  switch (spec.vnc) {
    case 'none':
      return '';
    case 'tcp':
      return `<graphics type='vnc' port='-1' autoport='yes'${password}><listen type='address' address='127.0.0.1'/></graphics>`;
    case 'socket':
      return `<graphics type='vnc' sharePolicy='force-shared'${password}><listen type='socket'/></graphics>`;
    case 'socket-not-shared':
      return `<graphics type='vnc'${password}><listen type='socket'/></graphics>`;
  }
};

const channelXml = (spec: ConsoleContractSpec): string => {
  switch (spec.clipboard) {
    case 'agent-disconnected':
      return `<channel type='qemu-vdagent'><source><clipboard copypaste='yes'/><mouse mode='client'/></source><target type='virtio' name='com.redhat.spice.0'/></channel>`;
    case 'spicevmc':
      return `<channel type='spicevmc'><target type='virtio' name='com.redhat.spice.0'/></channel>`;
    case 'none':
    case undefined:
      return '';
  }
};

/** A TCG guest on the q35 machine with the harness kernel, virtio-gpu and the devices `spec` asks for. */
const consoleDomainXml = (
  name: string,
  uuid: string,
  spec: ConsoleContractSpec,
): string => `<domain type='qemu'>
  <name>${name}</name>
  <uuid>${uuid}</uuid>
  <memory unit='MiB'>192</memory>
  <vcpu>1</vcpu>
  <os>
    <type arch='x86_64' machine='q35'>hvm</type>
    <kernel>${GUEST_KERNEL}</kernel>
    <initrd>${GUEST_INITRD}</initrd>
    <cmdline>${GUEST_CMDLINE}</cmdline>
  </os>
  <features><acpi/></features>
  <on_poweroff>destroy</on_poweroff>
  <on_reboot>restart</on_reboot>
  <devices>
    <video><model type='virtio' heads='1' primary='yes'/></video>
    ${graphicsXml(spec)}
    ${spec.clipboard === 'spicevmc' ? "<graphics type='spice'><listen type='socket'/></graphics>" : ''}
    ${spec.tablet ? "<input type='tablet' bus='usb'/>" : ''}
    ${channelXml(spec)}
  </devices>
</domain>`;

const localRecord = (): LibvirtHost => ({
  id: HOST_ID,
  kind: 'local',
  name: HOST_ID,
  enabled: true,
  poolSize: 3,
  address: null,
  port: null,
  username: null,
  pinnedFingerprint: null,
  publicKey: null,
  sealedPrivateKey: null,
  pendingPublicKey: null,
  pendingSealedPrivateKey: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const sshRecord = (id: string): LibvirtHost => ({
  ...localRecord(),
  id,
  kind: 'ssh',
  name: id,
  address: '127.0.0.1',
  port: 22,
  username: 'root',
  sealedPrivateKey: 'harness',
});

const harnessKeyPath = () =>
  process.env.CONSOLE_HARNESS_SSH_KEY ?? '/run/console-ssh/id_ed25519';

/** The SSH transport's dependencies for the daemon's sshd: the pin is remembered in memory, the key is `privateKey`. */
const sshDependencies = (privateKey: string): SshHostTransportDependencies => ({
  pins: {
    pin: async (_hostId, fingerprint) => fingerprint,
    presented: () => undefined,
  },
  storedKeys: async () => ({ current: 'harness', pending: null }),
  openKey: () => privateKey,
  promote: async () => undefined,
});

/** Runs a command in the daemon container over SSH (the daemon image's sshd, key authentication for root). */
const sshExec = (
  command: string,
  stdin?: string,
): Promise<{ stdout: string; code: number }> =>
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
          if (code === 0) resolve({ stdout, code });
          else reject(new Error(`${command} failed (${code}): ${stderr}`));
        });
        channel.end(stdin ?? '');
      });
    });
    client.connect({
      host: '127.0.0.1',
      port: 22,
      username: 'root',
      privateKey: readFileSync(harnessKeyPath()),
      // The daemon container is created for this run and shares our network.
      hostVerifier: () => true,
    });
  });

export interface ConsoleHarness {
  registry: LibvirtHostRegistry;
  lifecycle: LibvirtMachineLifecycleService;
  console: LibvirtConsoleService;
  hostId: string;
  /** Where libvirt puts the VNC sockets, as the runner sees them. */
  qemuDir: string;
  /** Defines a persistent machine and returns its UUID. */
  define(name: string, spec: ConsoleContractSpec): Promise<string>;
  /** Defines the machine again with `spec`: only the stored definition changes. */
  redefine(uuid: string, spec: ConsoleContractSpec): Promise<void>;
  /** Runs `virsh` in the daemon container against `qemu:///system`. */
  virsh(args: string[], stdin?: string): Promise<string>;
  /** The daemon's own sshd as a remote host of `registry` (the harness key, no restrictions), served by `console`. */
  sshHostId: string;
  /**
   * An SSH host of its own that authenticates with `privateKey` (a key the
   * test put in `authorized_keys` with `setAuthorizedKeys`), with its own
   * registry and console service. Closed by `dispose`.
   */
  startSshHost(privateKey: string): Promise<SshConsoleHost>;
  /** Runs a command in the daemon container as root over SSH. */
  sshExec(
    command: string,
    stdin?: string,
  ): Promise<{ stdout: string; code: number }>;
  /**
   * Replaces `authorized_keys` with the harness' own line plus `lines`. sshd
   * reads the file for every login, so nothing needs a restart.
   */
  setAuthorizedKeys(lines: readonly string[]): Promise<void>;
  /**
   * Adds `config` to sshd (`null` removes it) as `sshd_config.d/20-...conf`,
   * after the harness' own file, and makes sshd re-read its configuration.
   */
  setSshdConfig(config: string | null): Promise<void>;
  /** The contract suite's world. */
  world(): ConsoleContractWorld;
  /** Destroys every machine the harness defined, then stops the registry. */
  dispose(): Promise<void>;
}

/** An SSH host started by `startSshHost`. */
export interface SshConsoleHost {
  registry: LibvirtHostRegistry;
  sessions: SshConsoleSessions;
  console: LibvirtConsoleService;
  hostId: string;
  lifecycle: LibvirtMachineLifecycleService;
  stop(): Promise<void>;
}

const until = async (
  describeWait: string,
  done: () => boolean,
  timeoutMs = 60_000,
) => {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${describeWait}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

/** A registry over `records`, the console service and the lifecycle service, as the module wires them. */
const buildStack = async (
  records: LibvirtHost[],
  qemuDir: string,
  socketDir: string,
  privateKey: string,
) => {
  const registry = new LibvirtHostRegistry(
    { get: () => true } as never,
    {
      syncLocalHost: async () => records[0],
      list: async () => records.map((record) => ({ ...record })),
    } as never,
    {
      isEnabled: () => true,
      registerSupportSource: () => () => undefined,
      refreshSupport: () => undefined,
      subscribe: () => () => undefined,
    } as never,
    new HostConnectionHooks(),
    noHostMetrics as never,
    defaultHostTransports(socketDir, sshDependencies(privateKey)),
    new HostPrivateKeys(),
    new HostKeyPins({} as never),
  );
  await registry.onApplicationBootstrap();
  await until('the hosts to connect', () =>
    records.every(
      ({ id }) =>
        (registry.list().find((host) => host.id === id)?.state as HostState)
          ?.state === 'connected',
    ),
  );
  const sessions = new SshConsoleSessions(registry, {
    consoleSshSession: () => undefined,
    consoleSshChannel: () => undefined,
  });
  sessions.onModuleInit();
  const consoleService = new LibvirtConsoleService(
    registry,
    { getOrThrow: () => [qemuDir] } as never,
    sessions,
  );
  return {
    registry,
    sessions,
    console: consoleService,
    lifecycle: new LibvirtMachineLifecycleService(registry),
    stop: async () => {
      await sessions.onModuleDestroy();
      await registry.onModuleDestroy();
    },
  };
};

export const startConsoleHarness = async (): Promise<ConsoleHarness> => {
  const socketDir = required('CONSOLE_HARNESS_SOCKET_DIR');
  const qemuDir = required('CONSOLE_HARNESS_QEMU_DIR');
  const harnessKey = readFileSync(harnessKeyPath(), 'utf8');
  const stack = await buildStack(
    [localRecord(), sshRecord(SSH_HOST_ID)],
    qemuDir,
    socketDir,
    harnessKey,
  );
  const { registry, lifecycle, console: consoleService } = stack;
  const variants: SshConsoleHost[] = [];
  const startSshHost = async (privateKey: string): Promise<SshConsoleHost> => {
    const variant = await buildStack(
      [sshRecord(VARIANT_HOST_ID)],
      qemuDir,
      socketDir,
      privateKey,
    );
    const host: SshConsoleHost = {
      registry: variant.registry,
      sessions: variant.sessions,
      console: variant.console,
      lifecycle: variant.lifecycle,
      hostId: VARIANT_HOST_ID,
      stop: variant.stop,
    };
    variants.push(host);
    return host;
  };
  const originalKeys = (await sshExec(`cat ${AUTHORIZED_KEYS}`)).stdout;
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
    // sshd re-executes itself: give it a moment before the next login.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  };

  const names = new Map<string, string>();
  const virsh = async (args: string[], stdin?: string) =>
    (
      await sshExec(
        ['virsh', '--connect', 'qemu:///system', ...args]
          .map((part) => `'${part}'`)
          .join(' '),
        stdin,
      )
    ).stdout;
  const define = async (
    name: string,
    spec: ConsoleContractSpec,
    uuid: string = randomUUID(),
  ) => {
    names.set(uuid, name);
    await virsh(['define', '/dev/stdin'], consoleDomainXml(name, uuid, spec));
    return uuid;
  };
  const redefine = async (uuid: string, spec: ConsoleContractSpec) => {
    const name = names.get(uuid);
    if (!name) throw new Error(`${uuid} was not defined by this harness.`);
    await define(name, spec, uuid);
  };
  const dispose = async () => {
    for (const uuid of names.keys()) {
      await virsh(['destroy', uuid]).catch(() => undefined);
    }
    for (const variant of variants) await variant.stop();
    await setAuthorizedKeys([]).catch(() => undefined);
    await setSshdConfig(null).catch(() => undefined);
    await stack.stop();
  };
  return {
    registry,
    lifecycle,
    console: consoleService,
    hostId: HOST_ID,
    sshHostId: SSH_HOST_ID,
    startSshHost,
    sshExec,
    setAuthorizedKeys,
    setSshdConfig,
    qemuDir,
    define: (name, spec) => define(name, spec),
    redefine,
    virsh,
    world: () => ({
      console: consoleService,
      lifecycle,
      hostId: HOST_ID,
      unknownHostId: 'no-such-host',
      defineMachine: (name, spec) => define(name, spec),
      redefineMachine: redefine,
      undefineWhileRunning: async (uuid) => {
        await virsh(['undefine', uuid]);
      },
    }),
    dispose,
  };
};
