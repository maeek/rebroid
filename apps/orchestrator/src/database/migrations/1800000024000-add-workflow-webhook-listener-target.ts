import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a webhook start a workflow on a virtual machine: `targetKind` is
 * `virtual-machine`, `targetHostId` its libvirt host and `targetDeviceId` its
 * UUID. A NULL kind is a device, as for a schedule.
 */
export class AddWorkflowWebhookListenerTarget1800000024000 implements MigrationInterface {
  name = 'AddWorkflowWebhookListenerTarget1800000024000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE workflow_webhook_listeners ADD COLUMN targetKind varchar NULL',
    );
    await queryRunner.query(
      `ALTER TABLE workflow_webhook_listeners ADD COLUMN targetHostId varchar NOT NULL DEFAULT ''`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The older version takes every target for a device.
    await queryRunner.query(
      'DELETE FROM workflow_webhook_listeners WHERE targetKind IS NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE workflow_webhook_listeners DROP COLUMN targetHostId',
    );
    await queryRunner.query(
      'ALTER TABLE workflow_webhook_listeners DROP COLUMN targetKind',
    );
  }
}
