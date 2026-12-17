import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the open-machine claims of virtual machines: one row for each machine
 * that is open (anything but shut off) on a host. The owner comes from
 * `virtual_machine_metadata` when the claims are counted, so a transfer needs
 * no update here. There is no foreign key to `libvirt_hosts`: the domain
 * deletes the rows of a removed host itself.
 */
export class AddVirtualMachineClaims1800000014000 implements MigrationInterface {
  name = 'AddVirtualMachineClaims1800000014000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE virtual_machine_claims (
      hostId varchar NOT NULL,
      uuid varchar NOT NULL,
      origin varchar NOT NULL CHECK (origin IN ('rebroid', 'observed')),
      claimedAt datetime NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (hostId, uuid)
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE virtual_machine_claims');
  }
}
