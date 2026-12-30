import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the history of what Rebroid did in the background. */
export class AddJobs1800000043000 implements MigrationInterface {
  name = 'AddJobs1800000043000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE jobs (
      id varchar PRIMARY KEY NOT NULL,
      kind varchar NOT NULL,
      state varchar NOT NULL,
      subject varchar,
      hostId varchar,
      hostName varchar,
      taskName varchar,
      startedByUserId varchar,
      done integer,
      total integer,
      latest varchar,
      factsJson text NOT NULL,
      linesJson text NOT NULL,
      linesLeftOut integer NOT NULL,
      error text,
      startedAt datetime NOT NULL,
      endedAt datetime
    )`);
    await queryRunner.query('CREATE INDEX jobs_ended ON jobs (endedAt, id)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE jobs');
  }
}
