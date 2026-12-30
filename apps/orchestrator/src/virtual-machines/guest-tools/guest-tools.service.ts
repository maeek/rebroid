import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  GuestToolsChange,
  MachineGuestTools,
} from '@rebroid/core/virtual-machines/guest-tools';
import { isDiscImageName } from '@rebroid/core/virtual-machines/limits';
import {
  type DiskSource,
  LIBVIRT_MACHINE_DEFINITION,
  LIBVIRT_MACHINE_STORAGE,
  LibvirtAdapterError,
  type LibvirtMachineDefinitionPort,
  type LibvirtMachineStoragePort,
  type MachineRef,
  type StoragePoolRef,
} from '@rebroid/libvirt-adapter/contracts';
import { errorBody } from '../../common/errors/error-body';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { GuestToolsImage } from '../persistence/guest-tools-image.entity';
import { GuestToolsImageRepository } from '../persistence/guest-tools-image.repository';
import type { Caller } from '../scope/caller';
import {
  cdDrivesOf,
  driveForTools,
  drivesWithTools,
} from './guest-tools-drives';

/** Looks approved discs up in the storage, which the caller need not see. */
const systemCaller: Caller = { userId: 'rebroid', scope: 'all' };

/** An approved image that is there, with the ways a machine's XML can name it. */
interface OfferedImage extends GuestToolsImage {
  poolName: string;
  path: string | null;
}

const isIn =
  ({ poolName, volume, path }: OfferedImage) =>
  (source: DiskSource): boolean => {
    if (source.kind === 'volume')
      return source.pool === poolName && source.volume === volume;
    return source.kind === 'file' && source.path === path;
  };

/**
 * Discs with drivers and agents for guests. An administrator approves disc
 * images in a host's storage; whoever can see a machine of that host may then
 * insert one into it, or take it out again. Nobody else's disc is touched
 * without `replace`, and a disc that no administrator approved is never taken
 * out by `eject`.
 */
@Injectable()
export class GuestToolsService {
  constructor(
    private readonly images: GuestToolsImageRepository,
    private readonly model: InventoryReadModel,
    @Inject(LIBVIRT_MACHINE_STORAGE)
    private readonly storage: LibvirtMachineStoragePort,
    @Inject(LIBVIRT_MACHINE_DEFINITION)
    private readonly definitions: LibvirtMachineDefinitionPort,
    private readonly lifecycle: VirtualMachineLifecycleService,
  ) {}

  /** The names of the approved volumes of a pool. */
  async approvedIn(pool: StoragePoolRef): Promise<string[]> {
    const images = await this.images.listPool(pool);
    return images.map(({ volume }) => volume);
  }

  /** Approves a volume, or takes that back. The machines that have the disc in keep it. */
  async setApproved(
    caller: Caller,
    pool: StoragePoolRef,
    volume: string,
    approved: boolean,
  ): Promise<void> {
    const { volumes } = await this.model.listVolumes(
      caller,
      pool.hostId,
      pool.uuid,
    );
    if (!approved) return this.images.forget(pool, volume);
    if (!volumes.some(({ name }) => name === volume))
      throw new LibvirtAdapterError('NotFound');
    if (!isDiscImageName(volume)) {
      throw new BadRequestException(
        errorBody(
          'guest_tools_not_a_disc',
          'Only an ISO image can be guest tools.',
        ),
      );
    }
    await this.images.approve(pool, {
      volume,
      approvedByUserId: caller.userId,
    });
  }

  /** The volume is gone, so another one of its name starts without an approval. */
  forget(pool: StoragePoolRef, volume: string): Promise<void> {
    return this.images.forget(pool, volume);
  }

  async read(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineGuestTools> {
    this.model.assertVisible(caller, ref);
    const offered = await this.offered(ref.hostId, signal);
    const tools = offered.map(({ id, volume }) => ({ id, name: volume }));
    if (offered.length === 0)
      return { tools, inserted: null, replacesDisc: false };
    const drives = await this.drives(ref, signal);
    const imageIn = (list: typeof drives.now) =>
      offered.find((image) =>
        list.some(({ source }) => source !== null && isIn(image)(source)),
      );
    const now = imageIn(drives.now);
    const later = now ?? imageIn(drives.nextStart);
    return {
      tools,
      inserted: later
        ? { id: later.id, appliesAt: now ? 'now' : 'next-start' }
        : null,
      replacesDisc: driveForTools(drives, isAnyOf(offered)).replacesDisc,
    };
  }

  /**
   * Puts an approved disc into the machine's CD drive, while it runs too. A
   * running machine without a drive gets one at its next start. 409
   * `guest_tools_replaces_disc` when another disc would come out and `replace`
   * does not say so.
   */
  insert(
    context: MachineActionContext,
    ref: MachineRef,
    { id, replace }: { id: string; replace: boolean },
  ): Promise<GuestToolsChange> {
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'guest-tools-insert' },
      async (machine, signal) => {
        const offered = await this.offered(machine.hostId, signal);
        const image = offered.find((candidate) => candidate.id === id);
        if (!image) throw new LibvirtAdapterError('NotFound');
        const { target, replacesDisc } = driveForTools(
          await this.drives(machine, signal),
          isAnyOf(offered),
        );
        if (replacesDisc && !replace) {
          throw new ConflictException(
            errorBody(
              'guest_tools_replaces_disc',
              'Another disc is in the machine’s CD drive.',
            ),
          );
        }
        const volume = { poolUuid: image.poolUuid, volume: image.volume };
        return this.storage.setMedia(machine, { target, volume }, signal);
      },
      auditOutcome,
    );
  }

  /** Takes the guest tools out. Any other disc stays. */
  eject(
    context: MachineActionContext,
    ref: MachineRef,
  ): Promise<GuestToolsChange> {
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'guest-tools-eject' },
      async (machine, signal) => {
        const offered = await this.offered(machine.hostId, signal);
        const targets = drivesWithTools(
          await this.drives(machine, signal),
          isAnyOf(offered),
        );
        let appliesAt: GuestToolsChange['appliesAt'] = 'now';
        for (const target of targets) {
          const outcome = await this.storage.setMedia(
            machine,
            { target, volume: null },
            signal,
          );
          if (outcome.appliesAt === 'next-start') appliesAt = 'next-start';
        }
        return { appliesAt };
      },
      auditOutcome,
    );
  }

  private async drives(ref: MachineRef, signal?: AbortSignal) {
    const [disks, definition] = await Promise.all([
      this.storage.listDisks(ref, signal),
      this.definitions.read(ref, signal),
    ]);
    return cdDrivesOf(disks, definition);
  }

  /** The approved images whose volumes are there. A pool that is off offers none. */
  private async offered(
    hostId: string,
    signal?: AbortSignal,
  ): Promise<OfferedImage[]> {
    const images = await this.images.listHost(hostId);
    if (images.length === 0) return [];
    const { pools } = this.model.listStoragePools(systemCaller, hostId);
    const offered = await Promise.all(
      pools
        .filter(({ uuid }) => images.some(({ poolUuid }) => poolUuid === uuid))
        .map(async (pool) => {
          const { volumes } = await this.model
            .listVolumes(systemCaller, hostId, pool.uuid, signal)
            .catch(() => ({ volumes: [] }));
          const names = new Set(volumes.map(({ name }) => name));
          return images
            .filter(
              ({ poolUuid, volume }) =>
                poolUuid === pool.uuid && names.has(volume),
            )
            .map((image) => ({
              ...image,
              poolName: pool.name,
              path: pool.path && `${pool.path}/${image.volume}`,
            }));
        }),
    );
    return offered
      .flat()
      .sort((a, b) => a.volume.localeCompare(b.volume, 'en'));
  }
}

const isAnyOf = (images: readonly OfferedImage[]) => (source: DiskSource) =>
  images.some((image) => isIn(image)(source));

const auditOutcome = ({ appliesAt }: GuestToolsChange) =>
  appliesAt === 'next-start' ? { appliesAt } : {};
