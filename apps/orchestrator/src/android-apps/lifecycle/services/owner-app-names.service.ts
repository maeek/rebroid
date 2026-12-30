import { Injectable } from '@nestjs/common';
import { KeyedSerialQueue } from '../../../common/keyed-serial-queue';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { appNameKey } from '../utils/application-names';

/** The names of an owner's devices, which are unique for that owner. */
@Injectable()
export class OwnerAppNamesService {
  private readonly turns = new KeyedSerialQueue<string | null>();

  constructor(private readonly applications: AndroidApplicationsRepository) {}

  /**
   * Runs one change of an owner's devices at a time. A name that `keysOf` found
   * free inside of it stays free until the change is saved.
   */
  inTurn<T>(ownerUserId: string | null, change: () => Promise<T>): Promise<T> {
    return this.turns.run(ownerUserId, change);
  }

  /** The names in use, in the form they are compared in. */
  async keysOf(ownerUserId: string | null, exceptId?: string) {
    const apps = await this.applications.findOwnerAppNames(ownerUserId);
    return new Set(
      apps
        .filter((app) => app.id !== exceptId)
        .map((app) => appNameKey(app.name)),
    );
  }
}
