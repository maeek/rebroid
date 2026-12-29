import type { MigrationInterface, QueryRunner } from 'typeorm';

/** In the order they are given out, so that the first hosts look the least alike. */
const colors = [
  'blue',
  'orange',
  'violet',
  'teal',
  'pink',
  'amber',
  'cyan',
  'red',
  'lime',
  'indigo',
  'green',
  'slate',
];

/**
 * Adds the colour that tells a host apart wherever the console names it. The
 * hosts there are get one each, Rebroid's own first and then by age. The key
 * is not constrained here: the application validates it.
 */
export class AddHostColors1800000041000 implements MigrationInterface {
  name = 'AddHostColors1800000041000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE libvirt_hosts ADD COLUMN color varchar NOT NULL DEFAULT 'blue'`,
    );
    const hosts = (await queryRunner.query(
      `SELECT id FROM libvirt_hosts ORDER BY kind <> 'local', createdAt, id`,
    )) as Array<{ id: string }>;
    for (const [index, { id }] of hosts.entries())
      await queryRunner.query(
        'UPDATE libvirt_hosts SET color = ? WHERE id = ?',
        [colors[index % colors.length], id],
      );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE libvirt_hosts DROP COLUMN color');
  }
}
