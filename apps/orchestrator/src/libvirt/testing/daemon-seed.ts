import { spawn } from 'node:child_process';
import type {
  SeedHost,
  SeedMachine,
  SeedNetwork,
  SeedPool,
} from './inventory-seed';
import type { TestDaemon } from './test-daemon';

const MIB = 1024 * 1024;

/**
 * Runs `virsh` inside a test daemon's container against the daemon's own
 * `test:///default`. The test driver keeps its state only while some
 * connection is open, so seed a daemon while the host registry (or any other
 * client) is connected to it.
 */
const daemonVirsh = (
  daemon: TestDaemon,
  args: string[],
  stdin?: string,
): Promise<string> => {
  const engine = process.env.LIBVIRT_TEST_CONTAINER_ENGINE;
  if (!engine) throw new Error('LIBVIRT_TEST_CONTAINER_ENGINE is not set.');
  return new Promise((resolve, reject) => {
    const child = spawn(
      engine,
      [
        'exec',
        '-i',
        daemon.name,
        'virsh',
        '-c',
        'test+tcp://127.0.0.1/default',
        ...args,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0
        ? resolve(stdout)
        : reject(
            new Error(`virsh ${args.join(' ')} failed (${code}): ${stderr}`),
          ),
    );
    child.stdin.end(stdin ?? '');
  });
};

const domainXml = (machine: SeedMachine): string => `<domain type='test'>
  <name>${machine.name}</name>
  <uuid>${machine.uuid}</uuid>
  <memory unit='MiB'>${machine.memoryMiB}</memory>
  <vcpu>${machine.vcpus}</vcpu>
  <os><type arch='x86_64'>hvm</type><boot dev='hd'/></os>
  <devices>
${machine.disks
  .map(
    (disk) =>
      `    <disk type='file' device='${disk.device}'><driver name='qemu' type='raw'/><source file='${disk.file}'/><target dev='${disk.target}' bus='${disk.bus}'/>${disk.device === 'cdrom' ? '<readonly/>' : ''}</disk>`,
  )
  .join('\n')}
${machine.interfaces
  .map(
    (nic) =>
      `    <interface type='network'><mac address='${nic.mac}'/><source network='${nic.network}'/><model type='${nic.model}'/></interface>`,
  )
  .join('\n')}
${machine.graphics
  .map(
    (graphics) =>
      `    <graphics type='${graphics.type}' port='-1' autoport='yes' listen='${graphics.address}'${machine.graphicsPassword ? ` passwd='${machine.graphicsPassword}'` : ''}><listen type='address' address='${graphics.address}'/></graphics>`,
  )
  .join('\n')}
  </devices>
</domain>`;

const networkXml = (network: SeedNetwork): string => {
  const forward =
    network.forward === 'isolated'
      ? ''
      : `<forward mode='${network.forward}'/>`;
  const ip = network.ip
    ? `<ip address='${network.ip.address}' prefix='${network.ip.prefix}'>${
        network.ip.dhcp
          ? `<dhcp><range start='${network.ip.dhcp.start}' end='${network.ip.dhcp.end}'/></dhcp>`
          : ''
      }</ip>`
    : '';
  return `<network><name>${network.name}</name><uuid>${network.uuid}</uuid>${forward}<bridge name='${network.bridge}'/>${ip}</network>`;
};

const poolXml = (pool: SeedPool): string =>
  pool.type === 'netfs'
    ? `<pool type='netfs'><name>${pool.name}</name><uuid>${pool.uuid}</uuid><source><host name='nas.invalid'/><dir path='/export'/><format type='nfs'/></source><target><path>${pool.path}</path></target></pool>`
    : `<pool type='dir'><name>${pool.name}</name><uuid>${pool.uuid}</uuid><target><path>${pool.path}</path></target></pool>`;

const seedMachine = async (daemon: TestDaemon, machine: SeedMachine) => {
  const xml = domainXml(machine);
  if (machine.persistent) {
    await daemonVirsh(daemon, ['define', '/dev/stdin'], xml);
    if (machine.autostart) {
      await daemonVirsh(daemon, ['autostart', machine.name]);
    }
    if (machine.state !== 'shutoff') {
      await daemonVirsh(daemon, ['start', machine.name]);
    }
  } else {
    // A transient machine exists only while it runs.
    await daemonVirsh(daemon, ['create', '/dev/stdin'], xml);
  }
  if (machine.state === 'paused') {
    await daemonVirsh(daemon, ['suspend', machine.name]);
  }
};

const seedNetwork = async (daemon: TestDaemon, network: SeedNetwork) => {
  await daemonVirsh(daemon, ['net-define', '/dev/stdin'], networkXml(network));
  if (network.autostart) {
    await daemonVirsh(daemon, ['net-autostart', network.name]);
  }
  if (network.active) await daemonVirsh(daemon, ['net-start', network.name]);
};

const seedPool = async (daemon: TestDaemon, pool: SeedPool) => {
  await daemonVirsh(daemon, ['pool-define', '/dev/stdin'], poolXml(pool));
  if (pool.autostart) {
    await daemonVirsh(daemon, ['pool-autostart', pool.name]);
  }
  if (!pool.active) return;
  await daemonVirsh(daemon, ['pool-start', pool.name]);
  for (const volume of pool.volumes) {
    await daemonVirsh(daemon, [
      'vol-create-as',
      pool.name,
      volume.name,
      String(volume.capacityBytes / MIB) + 'M',
      '--format',
      volume.format,
    ]);
  }
};

/**
 * Writes a seed host into a test daemon with `virsh`. Networks and pools come
 * first, because machines refer to networks.
 */
export const seedDaemon = async (daemon: TestDaemon, host: SeedHost) => {
  for (const network of host.networks) await seedNetwork(daemon, network);
  for (const pool of host.pools) await seedPool(daemon, pool);
  for (const machine of host.machines) await seedMachine(daemon, machine);
};
