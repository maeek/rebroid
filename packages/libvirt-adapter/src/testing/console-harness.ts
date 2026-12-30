import { connectUnix, type LibvirtClient } from '@rebroid/libvirt-rpc';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { LibvirtConsolePort } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';
import { domainHandle } from '../inventory/handles';
import { uuidBytes } from '../inventory/uuid';
import { createLocalLibvirt } from '../local-libvirt';
import { routedLibvirtPorts } from '../operations/routed-libvirt-ports';
import { until } from './until';
import type {
  ConsoleContractSpec,
  ConsoleContractWorld,
} from './console-contract';

/**
 * Seam 2 of the console: the real adapter on a libvirtd with the QEMU driver (TCG, no KVM) in another
 * container. The runner (this process) shares the daemon's network and its
 * `/var/run/libvirt` and `/var/lib/libvirt/qemu` volumes, as the deployment
 * mounts them. `pnpm test:console-integration` starts both containers.
 */

/** The guest the daemon image ships: a Debian kernel and a busybox initramfs. */
const GUEST_KERNEL = '/opt/console-guest/vmlinuz';
const GUEST_INITRD = '/opt/console-guest/initrd.img';
const GUEST_CMDLINE = 'console=tty0 loglevel=0 vt.global_cursor_default=0';

const HOST_ID = 'console-local';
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
    ${spec.speaker ? "<sound model='pcspk'/>" : ''}
    ${channelXml(spec)}
  </devices>
</domain>`;

export interface ConsoleHarness {
  lifecycle: LibvirtMachineLifecyclePort;
  console: LibvirtConsolePort;
  hostId: string;
  /** Where libvirt puts the VNC sockets, as the runner sees them. */
  qemuDir: string;
  /** Defines a persistent machine and returns its UUID. */
  define(name: string, spec: ConsoleContractSpec): Promise<string>;
  /** Defines the machine again with `spec`: only the stored definition changes. */
  redefine(uuid: string, spec: ConsoleContractSpec): Promise<void>;
  /** The daemon's and QEMU's versions. */
  versions: string[];
  /** The contract suite's world. */
  world(): ConsoleContractWorld;
  /** Destroys every machine the harness defined, then disconnects. */
  dispose(): Promise<void>;
}

export const startConsoleHarness = async (): Promise<ConsoleHarness> => {
  const socketDir = required('CONSOLE_HARNESS_SOCKET_DIR');
  const qemuDir = required('CONSOLE_HARNESS_QEMU_DIR');
  const host = createLocalLibvirt({
    hostId: HOST_ID,
    socketDir,
    consoleSocketDirs: [qemuDir],
    // The runner has no GPU. A device that is none shows that the CPU takes over.
    consoleVideo: '/dev/dri/renderD128',
  });
  host.start();
  const { info } = await until('the host to connect', () => {
    const state = host.state();
    return state.state === 'connected' && state;
  });
  // The machines are made behind the adapter's back, as virsh would.
  const client: LibvirtClient = await connectUnix(
    join(socketDir, 'libvirt-sock'),
    { uri: 'qemu:///system' },
  );

  const names = new Map<string, string>();
  const define = async (
    name: string,
    spec: ConsoleContractSpec,
    uuid: string = randomUUID(),
  ) => {
    names.set(uuid, name);
    await client.domainDefineXmlFlags({
      xml: consoleDomainXml(name, uuid, spec),
      flags: 0,
    });
    return uuid;
  };
  const redefine = async (uuid: string, spec: ConsoleContractSpec) => {
    const name = names.get(uuid);
    if (!name) throw new Error(`${uuid} was not defined by this harness.`);
    await define(name, spec, uuid);
  };
  const dom = (uuid: string) => domainHandle(uuidBytes(uuid));
  const dispose = async () => {
    for (const uuid of names.keys()) {
      await client
        .domainDestroyFlags({ dom: dom(uuid), flags: 0 })
        .catch(() => undefined);
    }
    await client.close();
    await host.stop();
  };
  const { console: consolePort, machineLifecycle: lifecycle } =
    routedLibvirtPorts((hostId) => {
      if (hostId !== HOST_ID) throw new LibvirtAdapterError('NotFound');
      return host.ports;
    });
  return {
    lifecycle,
    console: consolePort,
    hostId: HOST_ID,
    qemuDir,
    versions: [`libvirt ${info.libvirtVersion}`, `QEMU ${info.qemuVersion}`],
    define: (name, spec) => define(name, spec),
    redefine,
    world: () => ({
      console: consolePort,
      lifecycle,
      hostId: HOST_ID,
      unknownHostId: 'no-such-host',
      defineMachine: (name, spec) => define(name, spec),
      redefineMachine: redefine,
      undefineWhileRunning: async (uuid) => {
        await client.domainUndefineFlags({ dom: dom(uuid), flags: 0 });
      },
    }),
    dispose,
  };
};
