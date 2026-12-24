import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keeps, for Remote Desktop of a machine's guest, the SHA-256 fingerprint of
 * the certificate that Rebroid trusts (NULL until a session used one) and the
 * address an administrator entered (NULL uses what the host finds).
 */
export class AddVirtualMachineRdp1800000026000 implements MigrationInterface {
  name = 'AddVirtualMachineRdp1800000026000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN rdpCertificate varchar',
    );
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata ADD COLUMN rdpAddress varchar',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN rdpAddress',
    );
    await queryRunner.query(
      'ALTER TABLE virtual_machine_metadata DROP COLUMN rdpCertificate',
    );
  }
}
