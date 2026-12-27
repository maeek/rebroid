import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The records that are drawn with an icon in a colour. */
const tables = [
  'virtual_machine_metadata',
  'container_workspaces',
  'container_workspace_templates',
  'remote_desktops',
];

/**
 * Adds the colour that people choose for the icon of a machine or a container
 * template. Null is automatic: the colour of the first letter of the name.
 * The key is not constrained here: the application validates it against the
 * set of colours, which can grow.
 */
export class AddMachineColors1800000035000 implements MigrationInterface {
  name = 'AddMachineColors1800000035000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables)
      await queryRunner.query(`ALTER TABLE ${table} ADD COLUMN color varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of tables)
      await queryRunner.query(`ALTER TABLE ${table} DROP COLUMN color`);
  }
}
