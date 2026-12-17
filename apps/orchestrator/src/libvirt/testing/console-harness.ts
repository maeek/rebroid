import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'ssh2';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { defaultHostTransports } from '../connection/host-transport';
import { noHostMetrics } from '../connection/libvirt-metrics';
import { LibvirtConsoleService } from '../console/libvirt-console.service';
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

export const HOST_ID = 'console-local';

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
export const consoleDomainXml = (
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
      privateKey: readFileSync(
        process.env.CONSOLE_HARNESS_SSH_KEY ?? '/run/console-ssh/id_ed25519',
      ),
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
  /** The contract suite's world. */
  world(): ConsoleContractWorld;
  /** Destroys every machine the harness defined, then stops the registry. */
  dispose(): Promise<void>;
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

export const startConsoleHarness = async (): Promise<ConsoleHarness> => {
  const socketDir = required('CONSOLE_HARNESS_SOCKET_DIR');
  const qemuDir = required('CONSOLE_HARNESS_QEMU_DIR');
  const record = localRecord();
  const registry = new LibvirtHostRegistry(
    { get: () => true } as never,
    {
      syncLocalHost: async () => record,
      list: async () => [{ ...record }],
    } as never,
    {
      isEnabled: () => true,
      registerSupportSource: () => () => undefined,
      refreshSupport: () => undefined,
      subscribe: () => () => undefined,
    } as never,
    new HostConnectionHooks(),
    noHostMetrics as never,
    // A local host never opens SSH, so the SSH dependencies stay unused.
    defaultHostTransports(socketDir, {} as never),
    new HostPrivateKeys(),
    new HostKeyPins({} as never),
  );
  await registry.onApplicationBootstrap();
  await until(
    'the local host to connect',
    () =>
      (registry.list().find(({ id }) => id === HOST_ID)?.state as HostState)
        ?.state === 'connected',
  );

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
  const lifecycle = new LibvirtMachineLifecycleService(registry);
  const consoleService = new LibvirtConsoleService(registry, {
    getOrThrow: () => [qemuDir],
  } as never);
  const redefine = async (uuid: string, spec: ConsoleContractSpec) => {
    const name = names.get(uuid);
    if (!name) throw new Error(`${uuid} was not defined by this harness.`);
    await define(name, spec, uuid);
  };
  const dispose = async () => {
    for (const uuid of names.keys()) {
      await virsh(['destroy', uuid]).catch(() => undefined);
    }
    await registry.onModuleDestroy();
  };
  return {
    registry,
    lifecycle,
    console: consoleService,
    hostId: HOST_ID,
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
