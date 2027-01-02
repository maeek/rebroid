import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Every column of `container_workspaces` beside `hostId`, in the order that their migrations added them. */
const columns = [
  'id',
  'ownerUserId',
  'name',
  'imageId',
  'imageDigest',
  'selkiesVersion',
  'desiredState',
  'containerId',
  'networkName',
  'subnet',
  'address',
  'homeVolume',
  'memoryMb',
  'cpus',
  'lastViewedAt',
  'reservation',
  'createdAt',
  'updatedAt',
  'templateId',
  'imageReference',
  'keepHome',
  'idleMinutes',
  'clipboard',
  'uploads',
  'allowInternet',
  'allowCidrs',
  'egressGatewayId',
  'cleanRun',
  'ownIdleMinutes',
  'downloads',
  'color',
].join(', ');

const rebuild = async (
  queryRunner: QueryRunner,
  {
    host,
    subnets,
    where = '',
  }: { host: string; subnets: string; where?: string },
) => {
  await queryRunner.query(`CREATE TABLE container_workspaces_next (
    id varchar PRIMARY KEY NOT NULL,
    ${host}
    ownerUserId varchar,
    name varchar NOT NULL,
    imageId varchar NOT NULL,
    imageDigest varchar NOT NULL,
    selkiesVersion varchar NOT NULL,
    desiredState varchar NOT NULL DEFAULT 'stopped' CHECK (desiredState IN ('running','stopped')),
    containerId varchar,
    networkName varchar NOT NULL,
    subnet varchar NOT NULL,
    address varchar NOT NULL,
    homeVolume varchar NOT NULL,
    memoryMb integer NOT NULL CHECK (memoryMb > 0),
    cpus real NOT NULL CHECK (cpus > 0),
    lastViewedAt datetime,
    reservation varchar,
    createdAt datetime NOT NULL DEFAULT (datetime('now')),
    updatedAt datetime NOT NULL DEFAULT (datetime('now')),
    templateId varchar,
    imageReference varchar,
    keepHome boolean NOT NULL DEFAULT 1 CHECK (keepHome IN (0,1)),
    idleMinutes integer CHECK (idleMinutes IS NULL OR idleMinutes >= 0),
    clipboard boolean NOT NULL DEFAULT 1 CHECK (clipboard IN (0,1)),
    uploads boolean NOT NULL DEFAULT 1 CHECK (uploads IN (0,1)),
    allowInternet boolean NOT NULL DEFAULT 1 CHECK (allowInternet IN (0,1)),
    allowCidrs text NOT NULL DEFAULT '[]',
    egressGatewayId varchar,
    cleanRun boolean NOT NULL DEFAULT 0 CHECK (cleanRun IN (0,1)),
    ownIdleMinutes integer CHECK (ownIdleMinutes IS NULL OR ownIdleMinutes >= 0),
    downloads boolean NOT NULL DEFAULT 1 CHECK (downloads IN (0,1)),
    color varchar,
    UNIQUE (${subnets})
  )`);
  await queryRunner.query(
    `INSERT INTO container_workspaces_next (${columns})
     SELECT ${columns} FROM container_workspaces ${where}`,
  );
  await queryRunner.query('DROP TABLE container_workspaces');
  await queryRunner.query(
    'ALTER TABLE container_workspaces_next RENAME TO container_workspaces',
  );
  await queryRunner.query(
    'CREATE INDEX container_workspaces_owner ON container_workspaces (ownerUserId)',
  );
};

/**
 * Says which host each container workspace is on, and lets two hosts use the
 * same subnet. What there is stays on Rebroid's own, and so do the templates
 * until an administrator lets them run elsewhere.
 */
export class AddContainerWorkspaceHosts1800000054000 implements MigrationInterface {
  name = 'AddContainerWorkspaceHosts1800000054000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await rebuild(queryRunner, {
      host: `hostId varchar NOT NULL DEFAULT 'local',`,
      subnets: 'hostId, subnet',
    });
    await queryRunner.query(
      'ALTER TABLE container_workspace_templates ADD COLUMN hostIds text',
    );
    await queryRunner.query(
      `UPDATE container_workspace_templates SET hostIds = '["local"]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE container_workspace_templates DROP COLUMN hostIds',
    );
    await rebuild(queryRunner, {
      host: '',
      subnets: 'subnet',
      where: `WHERE hostId = 'local'`,
    });
  }
}
