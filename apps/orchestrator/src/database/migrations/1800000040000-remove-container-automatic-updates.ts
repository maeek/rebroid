import type { MigrationInterface, QueryRunner } from 'typeorm';
import { AddContainerAutomaticUpdates1800000039000 } from './1800000039000-add-container-automatic-updates';

/** Rebroid only looks for updates by itself, so the task that made them goes away with all it kept. */
export class RemoveContainerAutomaticUpdates1800000040000 implements MigrationInterface {
  name = 'RemoveContainerAutomaticUpdates1800000040000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM scheduled_tasks WHERE actionType = 'update_containers'`,
    );
    await queryRunner.query(
      `DELETE FROM alert_messages WHERE alertId IN
         (SELECT id FROM alerts WHERE kind = 'container.update')`,
    );
    await queryRunner.query(
      `DELETE FROM alerts WHERE kind = 'container.update'`,
    );
    await queryRunner.query(
      `DELETE FROM alert_rules WHERE kind = 'container.update'`,
    );
    await queryRunner.query('DROP TABLE container_automatic_updates');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await new AddContainerAutomaticUpdates1800000039000().up(queryRunner);
  }
}
