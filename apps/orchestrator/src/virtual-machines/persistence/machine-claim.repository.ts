import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import { MachineClaim, type MachineClaimOrigin } from './machine-claim.entity';

/** Rows of the claims table. Counting and claiming take the caller's transaction manager. */
@Injectable()
export class MachineClaimRepository {
  constructor(
    @InjectRepository(MachineClaim)
    private readonly rows: Repository<MachineClaim>,
  ) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.rows.manager.transaction(work);
  }

  /** How many open machines the user owns: claims joined with the metadata that names the owner. */
  async countOwnedIn(
    manager: EntityManager,
    ownerUserId: string,
  ): Promise<number> {
    const [{ open }] = await manager.query<Array<{ open: number }>>(
      `SELECT COUNT(*) AS open FROM virtual_machine_claims c
         JOIN virtual_machine_metadata m ON m.hostId = c.hostId AND m.uuid = c.uuid
        WHERE m.ownerUserId = ?`,
      [ownerUserId],
    );
    return Number(open);
  }

  /** Removes the machine's claim; true when there was one. */
  async deleteIn(manager: EntityManager, ref: MachineRef): Promise<boolean> {
    const result = await manager
      .getRepository(MachineClaim)
      .delete({ hostId: ref.hostId, uuid: ref.uuid });
    return (result.affected ?? 0) > 0;
  }

  /** Adds the machine's claim unless it has one; true when a row was added. */
  async insertIn(
    manager: EntityManager,
    ref: MachineRef,
    origin: MachineClaimOrigin,
  ): Promise<boolean> {
    const claims = manager.getRepository(MachineClaim);
    const key = { hostId: ref.hostId, uuid: ref.uuid };
    if (await claims.existsBy(key)) return false;
    await claims.insert({ ...key, origin });
    return true;
  }

  listHost(hostId: string): Promise<MachineClaim[]> {
    return this.rows.findBy({ hostId });
  }

  /** Every host that has a claim. */
  async hostIds(): Promise<string[]> {
    const rows = await this.rows.find({ select: { hostId: true } });
    return [...new Set(rows.map(({ hostId }) => hostId))];
  }

  async deleteHost(hostId: string): Promise<void> {
    await this.rows.delete({ hostId });
  }

  /** Adds and removes claims in one transaction. */
  async apply(
    additions: readonly MachineRef[],
    removals: readonly MachineRef[],
  ): Promise<void> {
    if (additions.length === 0 && removals.length === 0) return;
    await this.transaction(async (manager) => {
      for (const ref of removals) await this.deleteIn(manager, ref);
      for (const ref of additions)
        await this.insertIn(manager, ref, 'observed');
    });
  }
}
