import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HostSummary,
  LIBVIRT_INVENTORY,
  LIBVIRT_MACHINE_INSIGHTS,
  LIBVIRT_NETWORK_CONFIG,
  LibvirtAdapterError,
  type LibvirtInventoryPort,
  type LibvirtMachineInsightsPort,
  type LibvirtNetworkConfigPort,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import pLimit from 'p-limit';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import type {
  MachineDefinitionFile,
  MachineDefinitionGap,
  MachineDefinitions,
} from '../../machine-definitions/contracts/machine-definitions.port';

/** A host that hangs holds a backup up no longer than this. */
const HOST_TIMEOUT_MS = 30_000;
/** Reads at once on one host, so that the console stays quick meanwhile. */
const READS_PER_HOST = 8;

/** One word for a folder or a file, from a name that may hold any character. */
const safeName = (name: string) =>
  name
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '_')
    .replace(/^\.+/, '_')
    .slice(0, 80);

/** Names repeat between hosts, and can differ only in what `safeName` drops. */
const uniqueName = (name: string, id: string) =>
  `${safeName(name)}-${safeName(id).slice(0, 8)}`;

/**
 * The definitions of virtual machines, networks and storage pools, as libvirt
 * stores them for the next start and without console passwords. libvirt stays
 * the source of truth (ADR-0004): these files are only for people, to define
 * a machine again on a host that was lost.
 */
@Injectable()
export class VirtualMachineDefinitions implements MachineDefinitions {
  private readonly logger = new Logger(VirtualMachineDefinitions.name);

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_INVENTORY)
    private readonly inventory: LibvirtInventoryPort,
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
    @Inject(LIBVIRT_NETWORK_CONFIG)
    private readonly networks: LibvirtNetworkConfigPort,
  ) {}

  async read(signal: AbortSignal) {
    const files: MachineDefinitionFile[] = [];
    const gaps: MachineDefinitionGap[] = [];
    if (!this.features.isEnabled('feature.virtual-machines'))
      return { files, gaps };
    // A host that an administrator turned off has nothing to do with Rebroid now.
    const hosts = this.hosts
      .list()
      .filter((host) => host.enabled && host.virtualMachines !== false);
    const results = await Promise.all(
      hosts.map((host) => this.readHost(host, signal)),
    );
    signal.throwIfAborted();
    for (const [index, { name }] of hosts.entries()) {
      const result = results[index]!;
      files.push(...result.files);
      if (result.gap) gaps.push({ host: name, reason: result.gap });
    }
    return { files, gaps };
  }

  private async readHost(
    host: HostSummary,
    signal: AbortSignal,
  ): Promise<{
    files: MachineDefinitionFile[];
    gap: MachineDefinitionGap['reason'] | null;
  }> {
    if (host.state.state !== 'connected') return { files: [], gap: 'away' };
    const limited = AbortSignal.any([
      signal,
      AbortSignal.timeout(HOST_TIMEOUT_MS),
    ]);
    const files: MachineDefinitionFile[] = [];
    let complete = true;
    const failed = (what: string, error: unknown) => {
      // Removed since the host was listed.
      if (error instanceof LibvirtAdapterError && error.kind === 'NotFound')
        return;
      complete = false;
      if (!signal.aborted)
        this.logger.warn(
          `A backup leaves out ${what} of host ${host.id}: ${String(error)}`,
        );
    };
    const snapshot = await this.inventory
      .readHostSnapshot(host.id, limited)
      .catch((error: unknown) => failed('everything', error));
    if (!snapshot) return { files, gap: 'away' };

    const folder = `virtual-machines/${uniqueName(host.name, host.id)}`;
    const limit = pLimit(READS_PER_HOST);
    const add = (
      kind: 'machines' | 'networks' | 'storage',
      items: ReadonlyArray<{ uuid: string; name: string }>,
      read: (ref: MachineRef) => Promise<string>,
    ) =>
      items.map(({ uuid, name }) =>
        limit(async () => {
          try {
            files.push({
              path: `${folder}/${kind}/${uniqueName(name, uuid)}.xml`,
              content: await read({ hostId: host.id, uuid }),
            });
          } catch (error) {
            failed(`${kind} ${uuid}`, error);
          }
        }),
      );
    await Promise.all([
      ...add('machines', snapshot.machines, (ref) =>
        this.storedMachine(ref, limited),
      ),
      ...add(
        'networks',
        snapshot.networks,
        async (ref) => (await this.networks.read(ref, limited)).config,
      ),
      ...add('storage', snapshot.pools, (ref) =>
        this.inventory.getStoragePoolXml(ref, limited),
      ),
    ]);
    files.sort((left, right) => left.path.localeCompare(right.path));
    return { files, gap: complete ? null : 'incomplete' };
  }

  /** What the machine starts with next. A running machine also has another definition, of its run. */
  private async storedMachine(ref: MachineRef, signal: AbortSignal) {
    const { xml } = await this.insights.pendingChanges(ref, signal);
    return xml?.next ?? this.inventory.getMachineXml(ref, signal);
  }
}
