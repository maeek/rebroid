import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the sign-ins that accounts save, which of them an account uses on each
 * remote connection, and the user name and the options of a remote desktop.
 */
export class AddSavedSignIns1800000033000 implements MigrationInterface {
  name = 'AddSavedSignIns1800000033000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE saved_sign_ins (
      id varchar PRIMARY KEY NOT NULL,
      ownerUserId varchar NOT NULL,
      name varchar NOT NULL,
      username varchar NOT NULL,
      domain varchar NOT NULL,
      secretType varchar NOT NULL CHECK (secretType IN ('none','password','key')),
      sealedSecret text,
      createdAt datetime NOT NULL,
      updatedAt datetime NOT NULL
    )`);
    await queryRunner.query(
      'CREATE INDEX saved_sign_ins_owner ON saved_sign_ins (ownerUserId)',
    );
    await queryRunner.query(`CREATE TABLE saved_sign_in_uses (
      userId varchar NOT NULL,
      connectionId varchar NOT NULL,
      endpoint varchar NOT NULL,
      signInId varchar NOT NULL REFERENCES saved_sign_ins (id) ON DELETE CASCADE,
      PRIMARY KEY (userId, connectionId)
    )`);
    await queryRunner.query(
      'CREATE INDEX saved_sign_in_uses_connection ON saved_sign_in_uses (connectionId)',
    );
    await queryRunner.query(
      'CREATE INDEX saved_sign_in_uses_sign_in ON saved_sign_in_uses (signInId)',
    );
    await queryRunner.query(
      `ALTER TABLE remote_desktops ADD COLUMN username varchar NOT NULL DEFAULT ''`,
    );
    await queryRunner.query(
      `ALTER TABLE remote_desktops ADD COLUMN options text NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE remote_desktops DROP COLUMN options');
    await queryRunner.query('ALTER TABLE remote_desktops DROP COLUMN username');
    await queryRunner.query('DROP TABLE saved_sign_in_uses');
    await queryRunner.query('DROP TABLE saved_sign_ins');
  }
}
