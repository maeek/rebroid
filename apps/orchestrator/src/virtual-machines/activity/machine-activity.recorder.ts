import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ConsoleSetupAppliesAt } from '../../libvirt/contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  LIBVIRT_INVENTORY,
  type LibvirtInventoryPort,
} from '../../libvirt/contracts/libvirt-inventory.port';
import {
  LIBVIRT_INVENTORY_EVENTS,
  type InventoryChange,
  type LibvirtInventoryEventsPort,
} from '../../libvirt/contracts/libvirt-inventory-events.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { InventoryReadEvent } from '../inventory/inventory-read-types';
import type {
  MachineActionHandle,
  MachineActionJournal,
  MachineActionRecord,
} from '../lifecycle/machine-actions';
import { ActivityOutboxRepository } from '../persistence/activity-outbox.repository';
import {
  activityActorOf,
  isReportedTransition,
  outsideActionOf,
  type ActivityAction,
  type ActivityActor,
  type ActivityReport,
} from './activity-rules';
import { ActivityOutboxSender } from './activity-outbox.sender';
import { InFlightActions } from './in-flight-actions';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

const maxRememberedNames = 5_000;

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

/** Errors after which the machine may or may not have changed: the action's events may still arrive. */
const isUncertain = (error: unknown) =>
  error instanceof LibvirtAdapterError &&
  (error.kind === 'Timeout' || error.kind === 'ConnectionLost');

/** A start refused for the owner's limit changed nothing and is not activity. */
const isQuotaRefusal = (error: unknown) =>
  error instanceof ConflictException &&
  (error.getResponse() as { code?: unknown }).code ===
    'open_machine_quota_exceeded';

const failureOf = (error: unknown) => {
  if (error instanceof LibvirtAdapterError) return error.kind;
  if (error instanceof HttpException) {
    const code = (error.getResponse() as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return 'Failed';
};

const outsideActor: ActivityActor = { kind: 'outside' };

/**
 * Turns what happens to machines into entries of the activity outbox.
 *
 * It is the lifecycle service's `MachineActionJournal`: every action is
 * recorded when it ends, with its actor (the calling user, or the scheduled
 * task). It also hears libvirt's events: a start, stop, pause, resume, define
 * or undefine that an action in flight (or just ended) explains is Rebroid's
 * own and adds nothing; any other is recorded as a change by "Outside
 * Rebroid". `config` events and networks and storage pools are not reported.
 * Nothing is recorded while `feature.virtual-machines` is off.
 */
@Injectable()
export class MachineActivityRecorder
  implements MachineActionJournal, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MachineActivityRecorder.name);
  private readonly inFlight = new InFlightActions();
  /** One at a time, so entries reach the outbox in the order things happened. */
  private readonly queue = new KeyedSerialQueue<'outbox'>();
  /** Machine names by `host/uuid`: an undefined machine is already gone from the read model. */
  private readonly names = new Map<string, string>();
  private stops: (() => void)[] = [];

  constructor(
    private readonly outbox: ActivityOutboxRepository,
    private readonly sender: ActivityOutboxSender,
    private readonly model: InventoryReadModel,
    @Inject(LIBVIRT_INVENTORY)
    private readonly inventory: Pick<LibvirtInventoryPort, 'getMachine'>,
    @Inject(LIBVIRT_INVENTORY_EVENTS)
    private readonly events: LibvirtInventoryEventsPort,
    private readonly features: FeatureFlagsService,
  ) {}

  onModuleInit() {
    for (const machine of this.model.snapshotAll().machines) {
      this.remember(machine);
    }
    this.stops.push(
      this.model.subscribe((event) => this.onReadEvent(event)),
      this.events.subscribe((change) => this.onChange(change)),
    );
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  begin(record: MachineActionRecord): MachineActionHandle {
    const tracking = this.inFlight.begin(
      record.ref,
      record.action,
      record.actor,
    );
    return {
      finish: (outcome) => {
        const now = Date.now();
        if (outcome.ok) {
          tracking.end(now, true);
          this.add(
            record.ref,
            record.action,
            activityActorOf(record.actor),
            now,
            { enabled: record.enabled, appliesAt: outcome.appliesAt },
          );
          return;
        }
        tracking.end(now, isUncertain(outcome.error));
        if (isQuotaRefusal(outcome.error)) return;
        this.add(
          record.ref,
          record.action,
          activityActorOf(record.actor),
          now,
          { enabled: record.enabled, failure: failureOf(outcome.error) },
        );
      },
    };
  }

  /** A viewer's console opened; the entry belongs to the user who opened it. */
  recordConsoleOpened(
    ref: MachineRef,
    userId: string,
    capabilities: { control: boolean; clipboard: boolean },
  ) {
    this.add(ref, 'console-opened', { kind: 'user', userId }, Date.now(), {
      console: capabilities,
    });
  }

  private onChange(change: InventoryChange) {
    if (
      !('uuid' in change) ||
      change.kind !== 'machine' ||
      !isReportedTransition(change.change)
    ) {
      return;
    }
    if (!this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)) return;
    const ref = { hostId: change.hostId, uuid: change.uuid.toLowerCase() };
    const now = Date.now();
    this.inFlight.sweep(now);
    if (this.inFlight.explain(ref, change.change, now)) return;
    this.add(ref, outsideActionOf(change.change), outsideActor, now, {});
  }

  private onReadEvent(event: InventoryReadEvent) {
    if (event.kind === 'machine') this.remember(event.machine);
    if (event.kind === 'host-machines') {
      for (const machine of event.machines) this.remember(machine);
    }
  }

  private remember(machine: { hostId: string; uuid: string; name: string }) {
    const key = keyOf(machine);
    this.names.delete(key);
    this.names.set(key, machine.name);
    if (this.names.size > maxRememberedNames) {
      const oldest = this.names.keys().next();
      if (!oldest.done) this.names.delete(oldest.value);
    }
  }

  /** Queues an entry for the outbox: the name is looked up in order, then the row is written. */
  private add(
    ref: MachineRef,
    action: ActivityAction,
    actor: ActivityActor,
    now: number,
    extra: {
      enabled?: boolean;
      failure?: string;
      appliesAt?: ConsoleSetupAppliesAt;
      console?: { control: boolean; clipboard: boolean };
    },
  ) {
    const occurredAt = new Date(now).toISOString();
    void this.queue
      .run('outbox', async () => {
        const report: ActivityReport = {
          reportId: randomUUID(),
          occurredAt,
          action,
          actor,
          outcome: extra.failure === undefined ? 'success' : 'failure',
          ...(extra.failure === undefined ? {} : { failure: extra.failure }),
          machine: {
            hostId: ref.hostId,
            hostName: this.hostName(ref.hostId),
            uuid: ref.uuid,
            name: await this.nameOf(ref),
            ...this.recordLabels(ref),
          },
          ...(extra.enabled === undefined ? {} : { enabled: extra.enabled }),
          ...(extra.appliesAt === undefined
            ? {}
            : { appliesAt: extra.appliesAt }),
          ...(extra.console === undefined ? {} : { console: extra.console }),
        };
        await this.outbox.add(occurredAt, JSON.stringify(report));
        this.sender.wake();
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Could not record virtual machine activity: ${String(error)}`,
        );
      });
  }

  /** The display name and icon of the machine's record, for the audit log. */
  private recordLabels(ref: MachineRef) {
    const { displayName, icon } = this.model.annotationOf(ref);
    return {
      ...(displayName === null ? {} : { displayName }),
      ...(icon === null ? {} : { icon }),
    };
  }

  private hostName(hostId: string): string {
    return (
      this.model.hostStatuses().find((host) => host.hostId === hostId)?.name ??
      hostId
    );
  }

  /** The machine's name, read from its host when no snapshot has shown it (a machine just defined); else its UUID. */
  private async nameOf(ref: MachineRef): Promise<string> {
    const known = this.names.get(keyOf(ref));
    if (known !== undefined) return known;
    try {
      const { name } = await this.inventory.getMachine(
        ref,
        AbortSignal.timeout(5_000),
      );
      this.remember({ ...ref, name });
      return name;
    } catch {
      return ref.uuid;
    }
  }
}
