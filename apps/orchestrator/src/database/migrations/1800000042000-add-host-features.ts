import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets an administrator turn the virtual machines or Docker of one agent off.
 * Every host keeps both.
 */
export class AddHostFeatures1800000042000 implements MigrationInterface {
  name = 'AddHostFeatures1800000042000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts ADD COLUMN virtualMachines boolean NOT NULL DEFAULT 1',
    );
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts ADD COLUMN docker boolean NOT NULL DEFAULT 1',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE libvirt_hosts DROP COLUMN docker');
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts DROP COLUMN virtualMachines',
    );
  }
}
