import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import { cutText } from '@rebroid/core/text/cut-text';
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits';
import {
  LibvirtAdapterError,
  type HostId,
  type MachineRef,
  LIBVIRT_MACHINE_LIFECYCLE,
  type LibvirtMachineLifecyclePort,
  LIBVIRT_MACHINE_PROVISIONING,
  type BlueprintVolumeRef,
  type DiskSource,
  type LibvirtMachineProvisioningPort,
  LIBVIRT_MACHINE_STORAGE,
  type LibvirtMachineStoragePort,
  type ProvisioningCapabilities,
  type RemovalDisk,
  type RemovalReport,
  type NetworkSummary,
  type StoragePoolSummary,
  type VolumeSummary,
  createDeadlineMs,
  mayHaveRun,
} from '@rebroid/libvirt-adapter/contracts';
import type { HostReadStatus } from '../inventory/inventory-read-types';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { HostChangeRunner } from '../lifecycle/host-change-runner';
import { MachineClaims } from '../lifecycle/machine-claims.service';
import {
  MACHINE_ACTION_JOURNAL,
  type MachineActionContext,
  type MachineActionJournal,
  type MachineActionResult,
} from '../lifecycle/machine-actions';
import {
  lowerCased,
  VirtualMachineLifecycleService,
} from '../lifecycle/virtual-machine-lifecycle.service';
import {
  newRecord,
  normalizeDisplayName,
  parseColor,
} from '../metadata/machine-metadata.rules';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
import { errorBody } from '../../common/errors/error-body';
import type { Caller } from '../scope/caller';
import {
  blueprintOf,
  generatedMachineName,
  parseMachineName,
  parseRecipe,
  RecipeError,
  type MachineRecipe,
} from './machine-recipe';
import { NetworkConfigService } from '../networks/network-config.service';
import { MachineTemplatesService } from './machine-templates.service';
import { osPresets, type OsPreset } from './os-presets';

/** A disk of a machine about to be deleted, and whether its volume may go with it. */
export interface RemovalPlanDisk extends RemovalDisk {
  /** Other machines on the host that use the same volume, as far as the caller sees them. A shared volume is never deleted. */
  sharedWith: string[];
  /** Whether the caller may delete the volume with the machine. */
  deletable: boolean;
  /** Whether the delete dialog ticks it at first: a machine's own disks, not its installation images. */
  suggested: boolean;
}

export interface CreationOptions {
  host: HostReadStatus;
  capabilities: ProvisioningCapabilities;
  presets: OsPreset[];
  pools: StoragePoolSummary[];
  volumes: VolumeSummary[];
  networks: NetworkSummary[];
}

export interface MachineCreateResult extends MachineActionResult {
  /** Steps after the machine was created that failed; it exists either way. */
  incomplete: 'autostart'[];
}

export interface CreateFromRecipeInput {
  hostId: string;
  name: unknown;
  displayName: unknown;
  color?: unknown;
  ownerUserId: string | null;
  recipe: unknown;
  xml: string | null;
  start: boolean;
}

export interface CreateFromTemplateInput {
  templateId: string;
  displayName: unknown;
  color?: unknown;
  start: boolean;
}

const badRequest = (error: RecipeError) =>
  new BadRequestException(
    errorBody('invalid_recipe', error.message, { fields: [error.field] }),
  );

const parsed = <T>(read: () => T): T => {
  try {
    return read();
  } catch (error) {
    if (error instanceof RecipeError) throw badRequest(error);
    throw error;
  }
};

/** A fixed address is handed out by MAC, so a recipe with one gets a MAC of its own when it has none. */
const withFixedMac = (recipe: MachineRecipe): MachineRecipe => {
  const network = recipe.network;
  if (!network?.fixedIp || network.mac) return recipe;
  const tail = [...randomBytes(3)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(':');
  return { ...recipe, network: { ...network, mac: `52:54:00:${tail}` } };
};

/** Reads host-level objects for the service's own checks, whoever the request is for. */
const systemCaller: Caller = { userId: 'rebroid', scope: 'all' };

/** How long after a create's deadline no such create can still be running. */
const settleMarginMs = 60_000;

/** A create that failed and may have made its machine all the same. */
interface UncertainCreate {
  ref: MachineRef;
  /** When it can no longer be running, so a missing machine never comes. */
  settleAt: number;
  /** Deletes its record and releases its address. */
  giveBack: () => Promise<void>;
}

const sourceKey = (disk: RemovalDisk): string | null => {
  if (disk.volume) return disk.volume.path;
  return disk.source;
};

/**
 * Creates and deletes machines. Administrators create from a recipe (the
 * full form, or their own edit of the XML it makes); anyone else creates
 * only from an enabled template, as the machine's owner, within the
 * template's limit per person.
 *
 * A create goes through the `HostChangeRunner`, its fixed address included,
 * so a restore refuses all of it or waits for all of it. The machine's UUID is
 * chosen here, so the activity log names it before libvirt defines it and
 * the `defined` event counts as Rebroid's own. Its record (owner, display
 * name, template) is written before libvirt is asked, then the machine is
 * read into the snapshot, and started under the owner's open-machine limit
 * when asked.
 *
 * A create that failed without an answer may still make its machine, so its
 * record and address stay until no create can be running any more. If the
 * host's live snapshot has no such machine then, both are given back.
 */
@Injectable()
export class MachineProvisioningService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MachineProvisioningService.name);
  private readonly queue = new KeyedSerialQueue<string>();
  private readonly uncertain = new Set<UncertainCreate>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private stop: (() => void) | null = null;

  constructor(
    private readonly changes: HostChangeRunner,
    @Inject(LIBVIRT_MACHINE_PROVISIONING)
    private readonly provisioning: LibvirtMachineProvisioningPort,
    @Inject(LIBVIRT_MACHINE_LIFECYCLE)
    private readonly power: LibvirtMachineLifecyclePort,
    @Inject(LIBVIRT_MACHINE_STORAGE)
    private readonly storage: Pick<LibvirtMachineStoragePort, 'listDisks'>,
    private readonly model: InventoryReadModel,
    private readonly store: MachineMetadataStore,
    private readonly claims: MachineClaims,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly templates: MachineTemplatesService,
    private readonly networks: NetworkConfigService,
    @Inject(MACHINE_ACTION_JOURNAL)
    private readonly journal: MachineActionJournal,
  ) {}

  onModuleInit() {
    this.stop = this.model.subscribe((event) => {
      if (event.kind === 'host-machines') {
        void this.settleUncertain(event.host.hostId);
      }
    });
  }

  onModuleDestroy() {
    this.stop?.();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  /** What the create form offers on a host. For `all` only. */
  async creationOptions(
    caller: Caller,
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<CreationOptions> {
    this.model.assertAll(caller);
    const capabilities = await this.provisioning.capabilities(hostId, signal);
    const { host, pools } = this.model.listStoragePools(caller, hostId);
    const running = pools.filter((pool) => pool.state === 'running');
    const volumes: VolumeSummary[] = [];
    for (const pool of running) {
      try {
        volumes.push(
          ...(await this.model.listVolumes(caller, hostId, pool.uuid, signal))
            .volumes,
        );
      } catch {
        // A pool that cannot list its volumes still takes new disks.
      }
    }
    return {
      host,
      capabilities,
      presets: Object.values(osPresets),
      pools: running,
      volumes,
      networks: this.model.listNetworks(caller, hostId).networks,
    };
  }

  /** The domain XML the form's recipe makes, for an administrator to read or edit. */
  async previewXml(
    caller: Caller,
    hostId: HostId,
    input: { name: unknown; recipe: unknown },
    signal?: AbortSignal,
  ): Promise<string> {
    this.model.assertAll(caller);
    const name = parsed(() => parseMachineName(input.name));
    const recipe = parsed(() =>
      parseRecipe(input.recipe, { forTemplate: false }),
    );
    return this.provisioning.domainXml(
      hostId,
      blueprintOf(recipe, name, randomUUID()),
      signal,
    );
  }

  /** An administrator's new machine. The owner, when given, sees it like any machine they own. */
  async createFromRecipe(
    context: MachineActionContext,
    input: CreateFromRecipeInput,
  ): Promise<MachineCreateResult> {
    this.model.assertAll(context.caller);
    const name = parsed(() => parseMachineName(input.name));
    const recipe = parsed(() =>
      parseRecipe(input.recipe, { forTemplate: false }),
    );
    const displayName = normalizeDisplayName(input.displayName ?? null);
    const color = parseColor(input.color ?? null);
    return this.create(context, {
      hostId: input.hostId,
      name,
      recipe,
      xml: input.xml,
      record: {
        ownerUserId: input.ownerUserId,
        displayName,
        color,
        templateId: null,
      },
      start: input.start,
    });
  }

  /** A new machine from a template, owned by the caller. */
  async createFromTemplate(
    context: MachineActionContext,
    input: CreateFromTemplateInput,
  ): Promise<MachineCreateResult> {
    const { caller } = context;
    const template = this.templates.usable(caller, input.templateId);
    const recipe = parsed(() =>
      parseRecipe(JSON.parse(template.recipe) as unknown, {
        forTemplate: true,
      }),
    );
    const displayName =
      normalizeDisplayName(input.displayName ?? null) ??
      cutText(
        template.name,
        machineMetadataLimits.maxDisplayNameLength,
      ).trimEnd();
    const color = parseColor(input.color ?? null);
    // One create at a time per person and template, so two cannot pass the limit together.
    return this.queue.run(`${template.id}/${caller.userId}`, async () => {
      if (
        template.maxPerUser !== null &&
        this.templates.countOwned(template.id, caller.userId) >=
          template.maxPerUser
      ) {
        throw new ConflictException(
          errorBody(
            'template_limit_reached',
            `You already have ${template.maxPerUser} machines from this template.`,
          ),
        );
      }
      return this.create(context, {
        hostId: template.hostId,
        name: generatedMachineName(displayName),
        recipe,
        xml: null,
        record: {
          ownerUserId: caller.userId,
          displayName,
          color,
          templateId: template.id,
        },
        start: input.start,
      });
    });
  }

  /** The machine's disks, with what the caller may delete along with it. */
  async removalPlan(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<RemovalPlanDisk[]> {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    const disks = await this.provisioning.removalDisks(ref, signal);
    const others = this.model
      .listMachineHardware(systemCaller, ref.hostId)
      .machines.filter((machine) => machine.uuid !== ref.uuid);
    return disks.map((disk) => {
      const key = sourceKey(disk);
      const users = key
        ? others.filter((machine) =>
            machine.disks.some((other) => {
              const source = other.source;
              if (!source) return false;
              if (source.kind === 'volume') {
                return (
                  disk.volume !== null &&
                  source.pool === disk.volume.poolName &&
                  source.volume === disk.volume.name
                );
              }
              return 'path' in source && source.path === key;
            }),
          )
        : [];
      const unshared = disk.volume !== null && users.length === 0;
      // What a template is made of belongs to every machine made from it later.
      const ownDisk =
        disk.volume !== null &&
        unshared &&
        disk.device === 'disk' &&
        !this.templates.usesVolume(ref.hostId, {
          poolUuid: disk.volume.poolUuid,
          volume: disk.volume.name,
        });
      return {
        ...disk,
        sharedWith: users
          .filter((machine) => this.isVisible(caller, ref.hostId, machine))
          .map((machine) => machine.name),
        deletable: caller.scope === 'all' ? unshared : ownDisk,
        suggested: ownDisk,
      };
    });
  }

  /**
   * Deletes a machine, and the volumes asked for once the definition is gone.
   * Every volume must be one `removalPlan` allows the caller to delete. With
   * `forceOff` a persistent machine is turned off before its deletion waits
   * for its other changes: one of them may hang until it is off.
   */
  async remove(
    context: MachineActionContext,
    given: MachineRef,
    input: { volumes: BlueprintVolumeRef[]; forceOff: boolean },
  ): Promise<{ host: HostReadStatus; report: RemovalReport }> {
    const ref = lowerCased(given);
    // A transient machine is gone once it is off, so its deletion turns it off.
    if (
      input.forceOff &&
      (await this.assertPersistentDeletable(context, ref, input.volumes))
    ) {
      await this.turnOff(context, ref);
    }
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'delete' },
      async (machine, signal) => {
        await this.assertDeletable(context, machine, input.volumes);
        const report = await this.provisioning.remove(
          machine,
          { volumes: input.volumes, forceOff: input.forceOff },
          signal,
        );
        await this.store.update([machine], () => null);
        this.model.machineRemoved(machine);
        await this.claims.release(machine);
        return { host: this.model.hostStatus(machine.hostId), report };
      },
    );
  }

  /**
   * Refuses the deletion before the machine is turned off for it, and returns
   * whether the machine is persistent. A change of the machine that hangs may
   * also keep its definition from being read. Its deletion then checks the
   * volumes once it is off.
   */
  private async assertPersistentDeletable(
    context: MachineActionContext,
    ref: MachineRef,
    volumes: readonly BlueprintVolumeRef[],
  ): Promise<boolean> {
    const { caller, signal } = context;
    try {
      await this.assertDeletable(context, ref, volumes);
      const { machine } = await this.model.getMachine(caller, ref, signal);
      return machine.persistent;
    } catch (error) {
      const isBusy =
        error instanceof LibvirtAdapterError && error.reason === 'host_busy';
      if (!isBusy) throw error;
      return this.model
        .listMachines(caller)
        .machines.some(
          ({ hostId, uuid, persistent }) =>
            hostId === ref.hostId && uuid === ref.uuid && persistent,
        );
    }
  }

  /** Turns the machine off by force, unless it is off. */
  private async turnOff(context: MachineActionContext, ref: MachineRef) {
    try {
      await this.lifecycle.perform(context, ref, 'force-off');
    } catch (error) {
      const isOff =
        error instanceof LibvirtAdapterError && error.kind === 'InvalidState';
      if (!isOff) throw error;
    }
  }

  private async assertDeletable(
    { caller, signal }: MachineActionContext,
    ref: MachineRef,
    volumes: readonly BlueprintVolumeRef[],
  ) {
    const plan = await this.removalPlan(caller, ref, signal);
    const allowed = new Set(
      plan.flatMap((disk) =>
        disk.deletable && disk.volume
          ? [`${disk.volume.poolUuid}/${disk.volume.name}`]
          : [],
      ),
    );
    const refused = volumes.find(
      (volume) =>
        !allowed.has(`${volume.poolUuid.toLowerCase()}/${volume.volume}`),
    );
    if (refused) {
      throw new ForbiddenException(
        errorBody(
          'volume_not_deletable',
          `The volume ${refused.volume} cannot be deleted with this machine.`,
        ),
      );
    }
  }

  /**
   * A clone reads its source while it is made, and a linked clone keeps
   * reading it afterwards. A copy of a disk a running machine writes to is
   * torn; a linked clone of a disk any machine may write to breaks once that
   * machine changes it. Both are refused.
   */
  private assertCloneSource(
    caller: Caller,
    hostId: HostId,
    recipe: MachineRecipe,
  ) {
    const disk = recipe.disk;
    if (disk?.kind !== 'clone') return;
    const { users } = this.usersOf(hostId, disk.from);
    const states = new Map(
      this.model
        .snapshotAll()
        .machines.filter((machine) => machine.hostId === hostId)
        .map((machine) => [machine.uuid, machine.state]),
    );
    const blocking =
      disk.mode === 'linked'
        ? users
        : users.filter((machine) => states.get(machine.uuid) !== 'shutoff');
    if (blocking.length > 0) {
      const name = this.isVisible(caller, hostId, blocking[0])
        ? blocking[0].name
        : 'another machine';
      throw new ConflictException(
        errorBody(
          'clone_source_in_use',
          disk.mode === 'linked'
            ? `A linked clone needs a base image no machine uses; ${name} uses this one.`
            : `Turn off ${name} before copying its disk.`,
        ),
      );
    }
  }

  /**
   * libvirt takes the format of a volume from its content, and a guest writes
   * all of the content of a raw disk. So the disk of a machine can pose as an
   * image that reads the disks of others. A disk that its machine uses as raw
   * is refused when libvirt would now read it in another format.
   */
  private async assertImageFormat(
    hostId: HostId,
    recipe: MachineRecipe,
    signal?: AbortSignal,
  ) {
    const disk = recipe.disk;
    if (!disk || disk.kind === 'new') return;
    const volume = disk.kind === 'clone' ? disk.from : disk;
    const { users, isVolume } = this.usersOf(hostId, volume);
    if (users.length === 0) return;
    const { volumes } = await this.model.listVolumes(
      systemCaller,
      hostId,
      volume.poolUuid,
      signal,
    );
    const format = volumes.find(({ name }) => name === volume.volume)?.format;
    if (!format || format === 'raw' || format === 'iso') return;
    for (const { uuid } of users) {
      const disks = await this.storage.listDisks({ hostId, uuid }, signal);
      const isRaw = disks.some(
        (used) =>
          isVolume(used.source) &&
          (used.format === null || used.format === 'raw'),
      );
      if (isRaw) {
        throw new LibvirtAdapterError(
          'Unsupported',
          'The machine of this disk uses it in another format.',
          'disk_image_unsafe',
        );
      }
    }
  }

  /** The machines on the host with a disk on the volume, and what tells that disk from their others. */
  private usersOf(hostId: HostId, volume: BlueprintVolumeRef) {
    const pool = this.model
      .listStoragePools(systemCaller, hostId)
      .pools.find((candidate) => candidate.uuid === volume.poolUuid);
    const path = pool?.path
      ? `${pool.path.replace(/\/+$/, '')}/${volume.volume}`
      : null;
    const isVolume = (source: DiskSource | null): boolean => {
      if (!source) return false;
      if (source.kind === 'volume') {
        return source.pool === pool?.name && source.volume === volume.volume;
      }
      return path !== null && 'path' in source && source.path === path;
    };
    const users = this.model
      .listMachineHardware(systemCaller, hostId)
      .machines.filter(({ disks }) =>
        disks.some(({ source }) => isVolume(source)),
      );
    return { users, isVolume };
  }

  private isVisible(
    caller: Caller,
    hostId: HostId,
    { uuid }: { uuid: string },
  ): boolean {
    return this.model.isVisible(caller, { hostId, uuid });
  }

  /**
   * Reserves the recipe's fixed address on its network before the machine
   * exists, so a taken address fails the create early. Returns how to give
   * the address back when the create fails after it.
   */
  private async reserveAddress(
    context: MachineActionContext,
    hostId: HostId,
    recipe: MachineRecipe,
  ): Promise<(() => Promise<void>) | null> {
    const network = recipe.network;
    if (!network?.fixedIp || !network.mac || network.kind !== 'network') {
      return null;
    }
    const target = this.model
      .listNetworks(systemCaller, hostId)
      .networks.find((candidate) => candidate.name === network.name);
    if (!target) {
      throw badRequest(
        new RecipeError('network.name', 'The network is not on this host.'),
      );
    }
    const ref = { hostId, uuid: target.uuid };
    const mac = network.mac;
    try {
      await this.networks.reserveAddress(context.caller, ref, {
        mac,
        ip: network.fixedIp,
      });
    } catch (error) {
      if (error instanceof UnprocessableEntityException) {
        throw badRequest(
          new RecipeError(
            'network.fixedIp',
            'Use a free address inside the network’s DHCP subnet.',
          ),
        );
      }
      throw error;
    }
    return () =>
      this.networks
        .releaseAddress(context.caller, ref, mac)
        .catch(() => undefined);
  }

  private async create(
    context: MachineActionContext,
    plan: {
      hostId: HostId;
      name: string;
      recipe: MachineRecipe;
      xml: string | null;
      record: {
        ownerUserId: string | null;
        displayName: string | null;
        color: string | null;
        templateId: string | null;
      };
      start: boolean;
    },
  ): Promise<MachineCreateResult> {
    this.assertCloneSource(context.caller, plan.hostId, plan.recipe);
    await this.assertImageFormat(plan.hostId, plan.recipe, context.signal);
    const uuid = randomUUID();
    const ref: MachineRef = { hostId: plan.hostId, uuid };
    const recipe = withFixedMac(plan.recipe);
    const blueprint = blueprintOf(recipe, plan.name, uuid);
    const incomplete: MachineCreateResult['incomplete'] = [];
    await this.changes.run({ kind: 'machine', ...ref }, async () => {
      context.signal?.throwIfAborted();
      const release = await this.reserveAddress(context, plan.hostId, recipe);
      const handle = this.journal.begin({
        ref,
        actor: context.actor,
        action: 'create',
      });
      const giveBack = async () => {
        await this.store.update([ref], () => null);
        await release?.();
      };
      const settleAt =
        Date.now() + createDeadlineMs(blueprint) + settleMarginMs;
      let asked = false;
      try {
        const now = new Date();
        await this.store.update([ref], () => ({
          ...newRecord(ref.hostId, ref.uuid, now),
          ...plan.record,
        }));
        asked = true;
        await this.provisioning.create(
          plan.hostId,
          blueprint,
          plan.xml,
          context.signal,
        );
      } catch (error) {
        handle.finish({ ok: false, error });
        if (asked && mayHaveRun(error)) {
          this.settleLater({ ref, settleAt, giveBack });
        } else {
          await giveBack();
        }
        throw error;
      }
      if (plan.recipe.autostart) {
        await this.power
          .setAutostart(ref, true, context.signal)
          .catch(() => incomplete.push('autostart'));
      }
      handle.finish({ ok: true });
    });
    if (plan.start) {
      return {
        ...(await this.lifecycle.perform(context, ref, 'start')),
        incomplete,
      };
    }
    const result = await this.model.readFresh(ref, context.signal);
    this.model.refreshMachineView(ref);
    return { ...result, incomplete };
  }

  private settleLater(create: UncertainCreate) {
    this.uncertain.add(create);
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        void this.settleUncertain(create.ref.hostId);
      },
      Math.max(0, create.settleAt - Date.now()),
    );
    timer.unref();
    this.timers.add(timer);
  }

  /** Runs when a create is due and whenever the host's snapshot is live again. */
  private async settleUncertain(hostId: HostId) {
    const snapshot = this.model.snapshotOf(hostId);
    if (!snapshot?.live) return;
    for (const create of [...this.uncertain]) {
      const { ref, settleAt, giveBack } = create;
      if (ref.hostId !== hostId || Date.now() < settleAt) continue;
      this.uncertain.delete(create);
      if (snapshot.machineIds.has(ref.uuid)) continue;
      try {
        await this.changes.runAtOnce(giveBack);
      } catch (error) {
        this.logger.warn(
          `Giving back the record of a machine that was not created failed: ${getErrorMessage(error)}`,
        );
        this.settleLater({ ...create, settleAt: Date.now() + settleMarginMs });
      }
    }
  }
}
