import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import { ActivityOutboxRow } from '../persistence/activity-outbox.entity';
import { ActivityOutboxRepository } from '../persistence/activity-outbox.repository';
import { MachineClaim } from '../persistence/machine-claim.entity';
import { MachineClaimRepository } from '../persistence/machine-claim.repository';
import { MachineMetadata } from '../persistence/machine-metadata.entity';
import { MachineMetadataRepository } from '../persistence/machine-metadata.repository';

/** An in-memory SQLite database at the latest schema, with the metadata repository on it. */
export const openMetadataDatabase = async () => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    migrations: orchestratorMigrations,
    migrationsRun: true,
    entities: [MachineMetadata, MachineClaim, ActivityOutboxRow],
  }).initialize();
  const repository = new MachineMetadataRepository(
    db.getRepository(MachineMetadata),
  );
  const claims = new MachineClaimRepository(db.getRepository(MachineClaim));
  const outbox = new ActivityOutboxRepository(
    db.getRepository(ActivityOutboxRow),
  );
  return {
    db,
    /** The activity outbox repository on the same database. */
    outbox,
    /** The claims repository on the same database, and its provider for a Nest testing module. */
    claims,
    claimsProvider: { provide: MachineClaimRepository, useValue: claims },
    /** For a Nest testing module that builds the store and service itself. */
    repositoryProvider: {
      provide: MachineMetadataRepository,
      useValue: repository,
    },
    repository,
  };
};
