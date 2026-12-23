import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keeps what each host's agent serves, as a JSON array of names, so that it is
 * known while the agent is away. NULL is an agent that was never asked.
 */
export class AddHostAgentServices1800000025000 implements MigrationInterface {
  name = 'AddHostAgentServices1800000025000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE host_agents ADD COLUMN services text');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE host_agents DROP COLUMN services');
  }
}
