import { randomUUID } from 'node:crypto';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const workspaceColumns = {
  templateId: 'varchar',
  imageReference: 'varchar',
  keepHome: 'boolean NOT NULL DEFAULT 1 CHECK (keepHome IN (0,1))',
  idleMinutes: 'integer CHECK (idleMinutes IS NULL OR idleMinutes >= 0)',
  clipboard: 'boolean NOT NULL DEFAULT 1 CHECK (clipboard IN (0,1))',
  uploads: 'boolean NOT NULL DEFAULT 1 CHECK (uploads IN (0,1))',
  allowInternet: 'boolean NOT NULL DEFAULT 1 CHECK (allowInternet IN (0,1))',
  allowCidrs: `text NOT NULL DEFAULT '[]'`,
  egressGatewayId: 'varchar',
};

/** `ungoogled-chromium` becomes `Ungoogled chromium`. */
const nameOf = (imageId: string) =>
  `${imageId.slice(0, 1).toUpperCase()}${imageId.slice(1).replaceAll('-', ' ')}`;

/**
 * Adds the templates that administrators make and accounts start container
 * workspaces from. A workspace keeps a copy of what its last start took from
 * the template, so that an edit does not reach a container that runs. It names
 * the template and the gateway without a foreign key: deleting a template
 * leaves its workspaces, and a gateway must never turn into none, which would
 * let the traffic out directly. A template's gateway cannot be deleted.
 *
 * Workspaces from before get a template for everyone for each image, large
 * enough for all of them, and keep every setting they have today.
 */
export class AddContainerWorkspaceTemplates1800000028000 implements MigrationInterface {
  name = 'AddContainerWorkspaceTemplates1800000028000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE container_workspace_templates (
      id varchar PRIMARY KEY NOT NULL,
      name varchar NOT NULL,
      description text NOT NULL DEFAULT (''),
      enabled boolean NOT NULL DEFAULT (1) CHECK (enabled IN (0,1)),
      imageId varchar,
      imageReference varchar,
      home varchar NOT NULL CHECK (home IN ('kept','temporary','user-choice')),
      containersPerUser integer NOT NULL CHECK (containersPerUser >= 1),
      audience varchar NOT NULL CHECK (audience IN ('everyone','groups')),
      groupIds text NOT NULL DEFAULT ('[]'),
      egressGatewayId varchar REFERENCES egress_gateways (id) ON DELETE RESTRICT,
      settings text NOT NULL,
      sealedEnvironment text,
      createdAt datetime NOT NULL DEFAULT (datetime('now')),
      updatedAt datetime NOT NULL DEFAULT (datetime('now')),
      CHECK ((imageId IS NULL) <> (imageReference IS NULL))
    )`);
    for (const [name, definition] of Object.entries(workspaceColumns))
      await queryRunner.query(
        `ALTER TABLE container_workspaces ADD COLUMN ${name} ${definition}`,
      );

    const images = (await queryRunner.query(
      `SELECT imageId, MAX(memoryMb) AS memoryMb, MAX(cpus) AS cpus
       FROM container_workspaces GROUP BY imageId ORDER BY imageId`,
    )) as { imageId: string; memoryMb: number; cpus: number }[];
    for (const { imageId, memoryMb, cpus } of images) {
      const id = randomUUID();
      await queryRunner.query(
        `INSERT INTO container_workspace_templates
           (id, name, imageId, home, containersPerUser, audience, settings)
         VALUES (?, ?, ?, 'kept', 20, 'everyone', ?)`,
        [
          id,
          nameOf(imageId),
          imageId,
          JSON.stringify({
            memoryMb,
            cpus,
            idleMinutes: null,
            clipboard: true,
            uploads: true,
            network: { internet: true, localNetworks: [] },
            appArguments: '',
            command: [],
          }),
        ],
      );
      await queryRunner.query(
        'UPDATE container_workspaces SET templateId = ? WHERE imageId = ?',
        [id, imageId],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const name of Object.keys(workspaceColumns).reverse())
      await queryRunner.query(
        `ALTER TABLE container_workspaces DROP COLUMN ${name}`,
      );
    await queryRunner.query('DROP TABLE container_workspace_templates');
  }
}
