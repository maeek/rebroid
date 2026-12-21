import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds virtual machine templates: an administrator's recipe for new
 * machines on one host, which people without administrator access can
 * create machines from. The recipe is JSON the application validates, since
 * its hardware choices grow with libvirt. `maxPerUser` bounds how many
 * machines one person keeps from a template. A machine records the template
 * it was made from, so the bound can be counted; there is no foreign key, so
 * deleting a template leaves its machines alone.
 */
export class AddVirtualMachineTemplates1800000020000 implements MigrationInterface {
  name = 'AddVirtualMachineTemplates1800000020000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE virtual_machine_templates (
      id varchar PRIMARY KEY NOT NULL,
      name varchar NOT NULL,
      description text NOT NULL DEFAULT (''),
      hostId varchar NOT NULL,
      recipe text NOT NULL,
      maxPerUser integer CHECK (maxPerUser IS NULL OR maxPerUser >= 1),
      enabled boolean NOT NULL DEFAULT (1),
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN templateId varchar',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN templateId',
    );
    await queryRunner.query('DROP TABLE virtual_machine_templates');
  }
}
