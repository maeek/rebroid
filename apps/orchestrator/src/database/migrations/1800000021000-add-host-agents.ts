import type { MigrationInterface, QueryRunner } from 'typeorm';
import { AddLibvirtHosts1800000011000 } from './1800000011000-add-libvirt-hosts';
import { AddRemoteLibvirtHosts1800000012000 } from './1800000012000-add-remote-libvirt-hosts';
import { AddLibvirtHostKeyAuthorized1800000019000 } from './1800000019000-add-libvirt-host-key-authorized';

const sshColumns =
  'address, port, username, pinnedFingerprint, publicKey, sealedPrivateKey, pendingPublicKey, pendingSealedPrivateKey, keyAuthorized';
const columns = `id, kind, name, enabled, ${sshColumns}, createdAt, updatedAt`;

/**
 * Allows hosts that are reached through a Rebroid agent. SSH hosts stay as
 * they are, but for the size of their connection pool, which has no use left.
 *
 * Adds the authority that signs the agents' certificates, whose private key is
 * sealed with the workflow keyring, and what identifies each host's agent,
 * which is only ever a hash.
 */
export class AddHostAgents1800000021000 implements MigrationInterface {
  name = 'AddHostAgents1800000021000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts RENAME TO previous_libvirt_hosts',
    );
    await queryRunner.query(`CREATE TABLE libvirt_hosts (
      id varchar PRIMARY KEY NOT NULL,
      kind varchar NOT NULL CHECK (kind IN ('local','agent','ssh')),
      name text NOT NULL,
      enabled boolean NOT NULL DEFAULT (1),
      address text,
      port integer CHECK (port IS NULL OR port BETWEEN 1 AND 65535),
      username text,
      pinnedFingerprint text,
      publicKey text,
      sealedPrivateKey text,
      pendingPublicKey text,
      pendingSealedPrivateKey text,
      keyAuthorized boolean NOT NULL DEFAULT (0),
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(
      `INSERT INTO libvirt_hosts (${columns})
       SELECT ${columns} FROM previous_libvirt_hosts`,
    );
    await queryRunner.query('DROP TABLE previous_libvirt_hosts');
    await queryRunner.query(`CREATE TABLE agent_authority (
      id integer PRIMARY KEY NOT NULL CHECK (id = 1),
      certificate text NOT NULL,
      sealedPrivateKey text NOT NULL,
      createdAt datetime NOT NULL DEFAULT (datetime('now'))
    )`);
    await queryRunner.query(`CREATE TABLE host_agents (
      hostId varchar PRIMARY KEY NOT NULL REFERENCES libvirt_hosts (id) ON DELETE CASCADE,
      keyHash text,
      enrolmentTokenHash text UNIQUE,
      enrolmentExpiresAt datetime,
      enrolmentKeyHash text
    )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE host_agents');
    await queryRunner.query('DROP TABLE agent_authority');
    await queryRunner.query(
      'ALTER TABLE libvirt_hosts RENAME TO next_libvirt_hosts',
    );
    // The migrations that made the older table never change, so it comes back exactly as it was.
    for (const migration of [
      new AddLibvirtHosts1800000011000(),
      new AddRemoteLibvirtHosts1800000012000(),
      new AddLibvirtHostKeyAuthorized1800000019000(),
    ]) {
      await migration.up(queryRunner);
    }
    // The older version cannot reach an agent host.
    await queryRunner.query(
      `INSERT INTO libvirt_hosts (${columns})
       SELECT ${columns} FROM next_libvirt_hosts WHERE kind <> 'agent'`,
    );
    await queryRunner.query('DROP TABLE next_libvirt_hosts');
  }
}
