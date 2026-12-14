import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Whether Rebroid re-attaches a gateway's recreated VPN container itself, restarting it. */
export class AddEgressGatewayKeepAttached1800000015000 implements MigrationInterface {
  name = 'AddEgressGatewayKeepAttached1800000015000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE egress_gateways ADD COLUMN keepAttached boolean NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('egress_gateways', 'keepAttached');
  }
}
