import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type Repository } from 'typeorm';
import type { RemoteDesktopSetupStatePort } from '../contracts/remote-desktop-setup-state.port';
import { type Caller, canSeeDesktop } from '../scope/caller';
import {
  isSameEndpoint,
  RemoteDesktop,
  type RemoteEndpoint,
} from './remote-desktop.entity';

/** What its form changes. */
export type DesktopChanges = Pick<
  RemoteDesktop,
  'host' | 'name' | 'options' | 'port' | 'protocol' | 'username'
> & {
  /** Left out, it stays. */
  color?: RemoteDesktop['color'];
};

/** A row as it was before a change and as it is now. */
export interface ChangedDesktop {
  before: RemoteDesktop;
  after: RemoteDesktop;
}

type EndpointOfRow = RemoteEndpoint & Pick<RemoteDesktop, 'id'>;

const endpointOf = ({ id, protocol, host, port }: EndpointOfRow) => ({
  id,
  protocol,
  host,
  port,
});

@Injectable()
export class RemoteDesktopsRepository implements RemoteDesktopSetupStatePort {
  constructor(
    @InjectRepository(RemoteDesktop)
    private readonly rows: Repository<RemoteDesktop>,
  ) {}

  count() {
    return this.rows.count();
  }

  /** What the caller may see, oldest first. */
  list({ userId, scope }: Caller): Promise<RemoteDesktop[]> {
    return this.rows.find({
      where: scope === 'all' ? {} : { ownerUserId: userId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  find(id: string) {
    return this.rows.findOneBy({ id });
  }

  /** Null also for one outside the caller's scope. */
  async findVisible(caller: Caller, id: string) {
    const row = await this.find(id);
    return row && canSeeDesktop(caller, row.ownerUserId) ? row : null;
  }

  /** Stores it unless its owner has `max` already. Returns whether it did. */
  insertWithin(max: number, row: RemoteDesktop): Promise<boolean> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(RemoteDesktop);
      const { ownerUserId } = row;
      if ((await rows.countBy({ ownerUserId })) >= max) return false;
      await rows.insert(row);
      return true;
    });
  }

  /** Forgets the trusted identity when it is another computer now. Null outside the caller's scope. */
  update(
    caller: Caller,
    id: string,
    changes: DesktopChanges,
  ): Promise<ChangedDesktop | null> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(RemoteDesktop);
      const before = await rows.findOneBy({ id });
      if (!before || !canSeeDesktop(caller, before.ownerUserId)) return null;
      const { color = before.color, ...rest } = changes;
      const changed = {
        ...rest,
        color,
        updatedAt: new Date(),
        ...(!isSameEndpoint(before, changes) && { identity: null }),
      };
      await rows.update({ id }, changed);
      return { before, after: { ...before, ...changed } };
    });
  }

  async delete(id: string) {
    await this.rows.delete({ id });
  }

  /** Deletes everything of these accounts and returns it. */
  deleteOwned(ownerUserIds: readonly string[]): Promise<RemoteDesktop[]> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(RemoteDesktop);
      const owned = { ownerUserId: In([...ownerUserIds]) };
      const found = await rows.findBy(owned);
      await rows.delete(owned);
      return found;
    });
  }

  /** Not a change of the entry, so it leaves `updatedAt`. */
  async markOpened(id: string, at: Date) {
    await this.rows.update({ id }, { lastOpenedAt: at });
  }

  // ---- the trusted identity: always of the computer that the caller read ----

  async readIdentity(desktop: EndpointOfRow): Promise<string | null> {
    const row = await this.rows.findOneBy(endpointOf(desktop));
    return row?.identity ?? null;
  }

  /** Stores it unless one is trusted already, in one statement. Returns whether it is the trusted one now. */
  async pinIdentityIfNone(
    desktop: EndpointOfRow,
    fingerprint: string,
  ): Promise<boolean> {
    const endpoint = endpointOf(desktop);
    const { affected } = await this.rows.update(
      [
        { ...endpoint, identity: IsNull() },
        { ...endpoint, identity: fingerprint },
      ],
      { identity: fingerprint },
    );
    return affected === 1;
  }

  /** False when it is another computer by now, or gone. */
  async trustIdentity(
    desktop: EndpointOfRow,
    fingerprint: string,
  ): Promise<boolean> {
    const { affected } = await this.rows.update(endpointOf(desktop), {
      identity: fingerprint,
    });
    return affected === 1;
  }
}
