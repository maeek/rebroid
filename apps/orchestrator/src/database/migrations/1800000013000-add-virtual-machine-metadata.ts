import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds what Rebroid records about a libvirt machine: its owner, tags and note,
 * keyed by host and libvirt UUID. There is no foreign key to `libvirt_hosts`:
 * removing a host keeps its machines' metadata. `unseenMs` and `checkedAt` are
 * the orphan clock, which only runs while the host's snapshot is live.
 */
export class AddVirtualMachineMetadata1800000013000 implements MigrationInterface {
  name = 'AddVirtualMachineMetadata1800000013000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE virtual_machine_metadata (
      hostId varchar NOT NULL,
      uuid varchar NOT NULL,
      ownerUserId varchar,
      tags text NOT NULL CHECK (json_valid(tags)),
      note text NOT NULL,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now')),
      lastSeenAt datetime NOT NULL,
      unseenMs integer NOT NULL DEFAULT 0 CHECK (unseenMs >= 0),
      checkedAt datetime NOT NULL,
      PRIMARY KEY (hostId, uuid)
    )`);
    await queryRunner.query(
      'CREATE INDEX virtual_machine_metadata_owner_idx ON virtual_machine_metadata (ownerUserId)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX virtual_machine_metadata_owner_idx');
    await queryRunner.query('DROP TABLE virtual_machine_metadata');
  }
}
