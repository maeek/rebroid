import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the columns of remote (SSH) libvirt hosts. The private key is stored
 * sealed with the workflow keyring; the other columns are null on the local host.
 */
export class AddRemoteLibvirtHosts1800000012000 implements MigrationInterface {
  name = 'AddRemoteLibvirtHosts1800000012000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const column of [
      'address text',
      'port integer CHECK (port IS NULL OR port BETWEEN 1 AND 65535)',
      'username text',
      'pinnedFingerprint text',
      'publicKey text',
      'sealedPrivateKey text',
      'pendingPublicKey text',
      'pendingSealedPrivateKey text',
    ]) {
      await queryRunner.query(`ALTER TABLE libvirt_hosts ADD COLUMN ${column}`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of [
      'pendingSealedPrivateKey',
      'pendingPublicKey',
      'sealedPrivateKey',
      'publicKey',
      'pinnedFingerprint',
      'username',
      'port',
      'address',
    ]) {
      await queryRunner.query(
        `ALTER TABLE libvirt_hosts DROP COLUMN ${column}`,
      );
    }
  }
}
