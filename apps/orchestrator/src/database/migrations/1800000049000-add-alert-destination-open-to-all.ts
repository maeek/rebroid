import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Lets an administrator open a destination to the messages of every account. Those that exist stay closed. */
export class AddAlertDestinationOpenToAll1800000049000 implements MigrationInterface {
  name = 'AddAlertDestinationOpenToAll1800000049000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE alert_destinations ADD COLUMN openToAll boolean NOT NULL DEFAULT 0',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE alert_destinations DROP COLUMN openToAll',
    );
  }
}
