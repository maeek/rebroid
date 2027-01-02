import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { type EntityManager, In, IsNull, Not, type Repository } from 'typeorm';
import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import { localHostId } from '@rebroid/core/contracts/host-values';
import type { ManagedRuntimeOwner } from '../../docker/contracts/managed-runtimes.port';

import {
  ContainerWorkspace,
  type WorkspaceSnapshot,
} from './container-workspace.entity';

/** Another change took the workspace over, or it is gone. What this change found out no longer counts. */
export class WorkspaceClaimLostError extends Error {
  constructor(id: string) {
    super(`Another change holds the container workspace ${id}.`);
    this.name = 'WorkspaceClaimLostError';
  }
}

type WorkspacePatch = Partial<
  WorkspaceSnapshot &
    Pick<
      ContainerWorkspace,
      | 'address'
      | 'cleanRun'
      | 'containerId'
      | 'desiredState'
      | 'hostId'
      | 'lastViewedAt'
      | 'reservation'
      | 'subnet'
    >
>;

/** The container workspaces. A change first claims its row, and then writes only while it still holds it. */
@Injectable()
export class ContainerWorkspacesRepository implements ManagedRuntimeOwner {
  readonly kind = workspaceKind;

  constructor(
    @InjectRepository(ContainerWorkspace)
    private readonly rows: Repository<ContainerWorkspace>,
  ) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.rows.manager.transaction(work);
  }

  list(ownerUserId?: string): Promise<ContainerWorkspace[]> {
    return this.rows.find({
      where: ownerUserId === undefined ? {} : { ownerUserId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  find(id: string, manager = this.rows.manager) {
    return manager.getRepository(ContainerWorkspace).findOneBy({ id });
  }

  /** All that one owner has, running or not. */
  countOwned(manager: EntityManager, ownerUserId: string) {
    return manager.getRepository(ContainerWorkspace).countBy({ ownerUserId });
  }

  /** All that one owner has from a template, running or not. */
  countFromTemplate(
    manager: EntityManager,
    ownerUserId: string,
    templateId: string,
  ) {
    return manager
      .getRepository(ContainerWorkspace)
      .countBy({ ownerUserId, templateId });
  }

  /** How many there are of each template. One without any is absent. */
  async countByTemplate(): Promise<ReadonlyMap<string | null, number>> {
    const rows = await this.rows
      .createQueryBuilder('workspace')
      .select('workspace.templateId', 'templateId')
      .addSelect('COUNT(*)', 'count')
      .groupBy('workspace.templateId')
      .getRawMany<{ templateId: string | null; count: number }>();
    return new Map(rows.map(({ templateId, count }) => [templateId, count]));
  }

  listFromTemplate(templateId: string) {
    return this.rows.findBy({ templateId });
  }

  /** The names one owner uses. */
  async ownedNames(
    manager: EntityManager,
    ownerUserId: string,
  ): Promise<ReadonlySet<string>> {
    const rows = await manager.getRepository(ContainerWorkspace).find({
      select: { id: true, name: true },
      where: { ownerUserId },
    });
    return new Set(rows.map(({ name }) => name));
  }

  count() {
    return this.rows.count();
  }

  /** Those on one host, or on all of them. */
  countRunning(hostId?: string) {
    return this.rows.countBy({
      desiredState: 'running',
      ...(hostId !== undefined && { hostId }),
    });
  }

  /** The hosts that have a workspace. */
  async usedHostIds(): Promise<string[]> {
    const rows = await this.rows
      .createQueryBuilder('workspace')
      .select('DISTINCT workspace.hostId', 'hostId')
      .getRawMany<{ hostId: string }>();
    return rows.map(({ hostId }) => hostId);
  }

  listRunning() {
    return this.rows.findBy({ desiredState: 'running' });
  }

  /** Those that run and send their internet traffic through the gateway, or through any gateway when none is given. */
  listRouted(gatewayId?: string) {
    return this.rows.findBy({
      desiredState: 'running',
      egressGatewayId: gatewayId ?? Not(IsNull()),
    });
  }

  /** Those that may have a container on Rebroid's own host, for its firewall. */
  listWithContainer(ids?: string[]) {
    return this.rows.findBy({
      hostId: localHostId,
      containerId: Not(IsNull()),
      ...(ids && { id: In(ids) }),
    });
  }

  async findExistingIds(ids: string[]): Promise<ReadonlySet<string>> {
    const rows = await this.rows.find({
      select: { id: true },
      where: { id: In(ids) },
    });
    return new Set(rows.map(({ id }) => id));
  }

  /** What the running workspaces of one owner, or on one host, may use together. */
  async runningTotals(
    manager: EntityManager,
    of: Partial<Pick<ContainerWorkspace, 'hostId' | 'ownerUserId'>>,
  ) {
    const running = await manager.getRepository(ContainerWorkspace).find({
      select: { id: true, cpus: true, memoryMb: true },
      where: {
        desiredState: 'running',
        ...(of.hostId !== undefined && { hostId: of.hostId }),
        ...(of.ownerUserId && { ownerUserId: of.ownerUserId }),
      },
    });
    return running.reduce(
      (total, { cpus, memoryMb }) => ({
        open: total.open + 1,
        cpus: total.cpus + cpus,
        memoryMb: total.memoryMb + memoryMb,
      }),
      { open: 0, cpus: 0, memoryMb: 0 },
    );
  }

  async usedSubnets(
    manager: EntityManager,
    hostId: string,
  ): Promise<ReadonlySet<string>> {
    const rows = await manager
      .getRepository(ContainerWorkspace)
      .find({ select: { id: true, subnet: true }, where: { hostId } });
    return new Set(rows.map(({ subnet }) => subnet));
  }

  async insert(
    manager: EntityManager,
    row: Omit<ContainerWorkspace, 'createdAt' | 'updatedAt'>,
  ): Promise<ContainerWorkspace> {
    const now = new Date();
    const inserted = { ...row, createdAt: now, updatedAt: now };
    await manager.getRepository(ContainerWorkspace).insert(inserted);
    return inserted;
  }

  /**
   * Leaves the workspaces of these accounts without an owner, and returns them
   * as they were. One that runs is also marked as interrupted, so that it is
   * stopped even when Rebroid restarts first.
   */
  clearOwners(ownerUserIds: readonly string[]): Promise<ContainerWorkspace[]> {
    const owned = { ownerUserId: In(ownerUserIds) };
    return this.transaction(async (manager) => {
      const rows = manager.getRepository(ContainerWorkspace);
      const before = await rows.findBy(owned);
      await rows.update(
        { ...owned, desiredState: 'running', reservation: IsNull() },
        { reservation: this.newReservation() },
      );
      await rows.update(owned, { ownerUserId: null, updatedAt: new Date() });
      return before;
    });
  }

  newReservation() {
    return randomUUID();
  }

  /** Takes the row for one change, unless another took it since it was read. */
  claim(
    row: ContainerWorkspace,
    patch: Omit<WorkspacePatch, 'reservation'> = {},
    manager = this.rows.manager,
  ) {
    return this.update(
      row,
      { ...patch, reservation: this.newReservation() },
      manager,
    );
  }

  /** Writes while the row's reservation is still the one it was read with, and returns the row as it is then. */
  async update(
    row: ContainerWorkspace,
    patch: WorkspacePatch,
    manager = this.rows.manager,
  ): Promise<ContainerWorkspace> {
    const changed = { ...patch, updatedAt: new Date() };
    const { affected } = await manager
      .getRepository(ContainerWorkspace)
      .update(
        { id: row.id, reservation: row.reservation ?? IsNull() },
        changed,
      );
    if (!affected) throw new WorkspaceClaimLostError(row.id);
    return { ...row, ...changed };
  }

  /** Not a change of the workspace, so it needs no claim and leaves `updatedAt`. */
  async markViewed(id: string, at: Date) {
    await this.rows.update({ id }, { lastViewedAt: at });
  }

  /** Counts from the next check on, also in the middle of a change, so it needs no claim. */
  async setOwnIdleMinutes(id: string, ownIdleMinutes: number | null) {
    await this.rows.update({ id }, { ownIdleMinutes });
  }

  /** Only how it is drawn, so it needs no claim either. */
  async setColor(id: string, color: string | null) {
    await this.rows.update({ id }, { color });
  }

  async delete({ id, reservation }: ContainerWorkspace) {
    const { affected } = await this.rows.delete({
      id,
      reservation: reservation ?? IsNull(),
    });
    if (!affected) throw new WorkspaceClaimLostError(id);
  }
}
