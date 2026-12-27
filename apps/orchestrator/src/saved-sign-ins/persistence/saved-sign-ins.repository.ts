import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { SavedSignIn, SavedSignInUse } from './saved-sign-in.entity';

type UseKey = Pick<SavedSignInUse, 'connectionId' | 'endpoint' | 'userId'>;

@Injectable()
export class SavedSignInsRepository {
  constructor(
    @InjectRepository(SavedSignIn)
    private readonly rows: Repository<SavedSignIn>,
    @InjectRepository(SavedSignInUse)
    private readonly uses: Repository<SavedSignInUse>,
  ) {}

  count(): Promise<number> {
    return this.rows.count();
  }

  /** The account's own, by name. */
  list(ownerUserId: string): Promise<SavedSignIn[]> {
    return this.rows.find({
      where: { ownerUserId },
      order: { name: 'ASC', id: 'ASC' },
    });
  }

  find(ownerUserId: string, id: string): Promise<SavedSignIn | null> {
    return this.rows.findOneBy({ id, ownerUserId });
  }

  /** Stores it unless its owner has `max` already. Returns whether it did. */
  insertWithin(max: number, row: SavedSignIn): Promise<boolean> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(SavedSignIn);
      const { ownerUserId } = row;
      if ((await rows.countBy({ ownerUserId })) >= max) return false;
      await rows.insert(row);
      return true;
    });
  }

  /** Null when the account has no such sign-in. */
  update(
    ownerUserId: string,
    id: string,
    changes: Partial<SavedSignIn>,
  ): Promise<SavedSignIn | null> {
    return this.rows.manager.transaction(async (manager) => {
      const rows = manager.getRepository(SavedSignIn);
      const row = await rows.findOneBy({ id, ownerUserId });
      if (!row) return null;
      await rows.update({ id }, changes);
      return { ...row, ...changes };
    });
  }

  /** Returns whether the account had it. */
  delete(ownerUserId: string, id: string): Promise<boolean> {
    return this.rows.manager.transaction(async (manager) => {
      const { affected } = await manager
        .getRepository(SavedSignIn)
        .delete({ id, ownerUserId });
      if (!affected) return false;
      await manager.getRepository(SavedSignInUse).delete({ signInId: id });
      return true;
    });
  }

  async deleteOwned(ownerUserIds: readonly string[]): Promise<void> {
    await this.rows.manager.transaction(async (manager) => {
      const users = In([...ownerUserIds]);
      await manager.getRepository(SavedSignInUse).delete({ userId: users });
      await manager.getRepository(SavedSignIn).delete({ ownerUserId: users });
    });
  }

  // ---- where they are used ----

  usesOf(
    userId: string,
    connectionIds: readonly string[],
  ): Promise<SavedSignInUse[]> {
    return this.uses.findBy({ userId, connectionId: In([...connectionIds]) });
  }

  /** The sign-in used on this computer. */
  async findUsed(use: UseKey): Promise<SavedSignIn | null> {
    const found = await this.uses.findOneBy(use);
    return found && this.find(use.userId, found.signInId);
  }

  async setUse(
    { userId, connectionId, endpoint }: UseKey,
    signInId: string | null,
  ): Promise<void> {
    if (signInId === null) {
      await this.uses.delete({ userId, connectionId });
      return;
    }
    await this.uses.upsert({ userId, connectionId, endpoint, signInId }, [
      'userId',
      'connectionId',
    ]);
  }

  async deleteUses(connectionIds: readonly string[]): Promise<void> {
    await this.uses.delete({ connectionId: In([...connectionIds]) });
  }
}
