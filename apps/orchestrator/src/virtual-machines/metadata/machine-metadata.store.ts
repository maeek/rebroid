import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { KeyboardLayoutId } from '@rebroid/rfb/keyboard';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { MachineOwnership } from '../inventory/machine-ownership';
import type {
  MachineMetadata,
  StoredConnection,
} from '../persistence/machine-metadata.entity';
import { MachineMetadataRepository } from '../persistence/machine-metadata.repository';
import {
  annotationOf,
  effectiveKeyboardLayout,
  isBlank,
  type MachineAnnotation,
  type MachineRdpSettings,
} from './machine-metadata.rules';

/**
 * What to do with a row: a new record, `null` to delete it, `undefined` to
 * leave it. It receives `undefined` for a ref without a row.
 */
export type MetadataChange = (
  record: MachineMetadata | undefined,
) => MachineMetadata | null | undefined;

const keyOf = ({ hostId, uuid }: MachineRef) => `${hostId}/${uuid}`;

/**
 * The metadata table with an in-memory copy, which is what the read model
 * asks (synchronously, for every machine of every list) through
 * `MACHINE_OWNERSHIP`. Writes run one at a time: the table changes first, then
 * the copy, so a failed write leaves both as they were.
 */
@Injectable()
export class MachineMetadataStore implements MachineOwnership, OnModuleInit {
  private readonly records = new Map<string, MachineMetadata>();
  private turn: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(MachineMetadataRepository)
    private readonly repository: MachineMetadataRepository,
  ) {}

  async onModuleInit() {
    for (const record of await this.repository.list()) {
      this.records.set(keyOf(record), record);
    }
  }

  /** The owner, or null for a machine nobody owns and for one whose host was removed: both are for administrators only. */
  ownerOf(ref: MachineRef): string | null {
    const record = this.records.get(keyOf(ref));
    if (!record || record.hostRemovedAt) return null;
    return record.ownerUserId;
  }

  metadataOf(
    ref: MachineRef,
  ): Pick<
    MachineAnnotation,
    'tags' | 'note' | 'displayName' | 'icon' | 'color'
  > {
    const { tags, note, displayName, icon, color } = annotationOf(
      this.records.get(keyOf(ref)),
    );
    return { tags, note, displayName, icon, color };
  }

  /** The layout of the machine's guest keyboard, `us` when none is set. */
  keyboardLayoutOf(ref: MachineRef): KeyboardLayoutId {
    return effectiveKeyboardLayout(
      this.records.get(keyOf(ref))?.keyboardLayout,
    );
  }

  rdpOf(ref: MachineRef): MachineRdpSettings {
    const record = this.records.get(keyOf(ref));
    return {
      certificate: record?.rdpCertificate ?? null,
      address: record?.rdpAddress ?? null,
    };
  }

  /** The remote desktops linked to the machine. Do not change them. */
  connectionsOf(ref: MachineRef): readonly StoredConnection[] {
    return this.records.get(keyOf(ref))?.connections ?? [];
  }

  get(ref: MachineRef): MachineMetadata | undefined {
    return this.records.get(keyOf(ref));
  }

  /** The rows as they are now. Do not change them. */
  all(): readonly MachineMetadata[] {
    return [...this.records.values()];
  }

  /** Applies `change` to each ref. Returns the refs whose row was created, changed or deleted. */
  update(
    refs: readonly MachineRef[],
    change: MetadataChange,
  ): Promise<MachineRef[]> {
    return this.enqueue(() => this.apply(refs, change));
  }

  /** Applies `change` to every row that matches, decided when the write's turn comes. */
  updateWhere(
    match: (record: MachineMetadata) => boolean,
    change: MetadataChange,
  ): Promise<MachineRef[]> {
    return this.enqueue(() =>
      this.apply(
        [...this.records.values()]
          .filter(match)
          .map(({ hostId, uuid }) => ({ hostId, uuid })),
        change,
      ),
    );
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.turn.then(work, work);
    this.turn = run.catch(() => undefined);
    return run;
  }

  private async apply(
    refs: readonly MachineRef[],
    change: MetadataChange,
  ): Promise<MachineRef[]> {
    const saves: MachineMetadata[] = [];
    const removals: MachineRef[] = [];
    for (const ref of refs) {
      const current = this.records.get(keyOf(ref));
      const next = change(current);
      if (next === undefined || next === current) continue;
      if (next === null || isBlank(next)) {
        if (current) removals.push(ref);
      } else {
        saves.push(next);
      }
    }
    if (saves.length === 0 && removals.length === 0) return [];
    const saved = await this.repository.apply(saves, removals);
    for (const ref of removals) this.records.delete(keyOf(ref));
    for (const record of saved) this.records.set(keyOf(record), record);
    return [...saves, ...removals].map(({ hostId, uuid }) => ({
      hostId,
      uuid,
    }));
  }
}
