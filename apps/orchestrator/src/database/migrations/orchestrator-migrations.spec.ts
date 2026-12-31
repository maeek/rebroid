import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { knownOrchestratorMigrationNames, orchestratorMigrations } from '.';
import { InitializeSqliteSchema1800000009000 } from './1800000009000-initialize-sqlite-schema';
import { AddHostAgents1800000021000 } from './1800000021000-add-host-agents';
import { AddWorkflowRunTargetHost1800000022000 } from './1800000022000-add-workflow-run-target-host';
import { AddWorkflowTriggerTargetHost1800000023000 } from './1800000023000-add-workflow-trigger-target-host';
import { AddWorkflowWebhookListenerTarget1800000024000 } from './1800000024000-add-workflow-webhook-listener-target';
import { AddHostAgentServices1800000025000 } from './1800000025000-add-host-agent-services';
import { AddVirtualMachineRdp1800000026000 } from './1800000026000-add-virtual-machine-rdp';
import { AddContainerWorkspaceTemplates1800000028000 } from './1800000028000-add-container-workspace-templates';
import { AddRemoteDesktops1800000029000 } from './1800000029000-add-remote-desktops';
import { AddVirtualMachineConnections1800000030000 } from './1800000030000-add-virtual-machine-connections';
import { AddContainerWorkspaceOverrides1800000031000 } from './1800000031000-add-container-workspace-overrides';
import { AddContainerWorkspaceDownloads1800000032000 } from './1800000032000-add-container-workspace-downloads';
import { AddSavedSignIns1800000033000 } from './1800000033000-add-saved-sign-ins';
import { AddWorkspaceRegistries1800000034000 } from './1800000034000-add-workspace-registries';
import { AddMachineColors1800000035000 } from './1800000035000-add-machine-colors';
import { AddWorkflowRunHistoryIndex1800000036000 } from './1800000036000-add-workflow-run-history-index';
import { RemoveContainerAutomaticUpdates1800000040000 } from './1800000040000-remove-container-automatic-updates';
import { AddHostColors1800000041000 } from './1800000041000-add-host-colors';
import { AddHostFeatures1800000042000 } from './1800000042000-add-host-features';
import { AddContainerWorkspaces1800000027000 } from './1800000027000-add-container-workspaces';
import { AutomationRunEgressRestore } from '../../automations/entities/automation-run-egress-restore.entity';
import { EgressGateway } from '../../egress-gateways/persistence/egress-gateway.entity';

const releasesDirectory = join(__dirname, '../../../test/fixtures/releases');

const open = (
  database: string,
  migrate: boolean,
  migrations: typeof orchestratorMigrations = orchestratorMigrations,
) =>
  new DataSource({
    type: 'better-sqlite3',
    database,
    prepareDatabase: (connection: { pragma: (source: string) => unknown }) => {
      connection.pragma('foreign_keys = ON');
    },
    ...(migrate ? { migrations, migrationsRun: true } : {}),
  }).initialize();

const tableNames = async (db: DataSource) =>
  (
    (await db.query(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )) as Array<{ name: string }>
  ).map(({ name }) => name);

const rowCounts = async (db: DataSource) => {
  const counts: Record<string, number> = {};
  for (const table of await tableNames(db)) {
    const [{ count }] = (await db.query(
      `SELECT count(*) AS count FROM "${table}"`,
    )) as Array<{ count: number }>;
    counts[table] = count;
  }
  return counts;
};

const schemaOf = async (db: DataSource) => {
  const schema: Record<string, unknown> = {};
  for (const table of await tableNames(db)) {
    const indexes = (await db.query(
      `SELECT name, "unique", partial FROM pragma_index_list('${table}')
       ORDER BY name`,
    )) as Array<{ name: string }>;
    schema[table] = {
      columns: await db.query(
        `SELECT name, type, "notnull", dflt_value, pk
         FROM pragma_table_info('${table}') ORDER BY name`,
      ),
      // SQLite numbers the indexes behind inline constraints, so a rebuilt table can rename them.
      indexes: indexes.filter(({ name }) => !name.startsWith('sqlite_')),
    };
  }
  return schema;
};

const migrationsBefore = (migration: (typeof orchestratorMigrations)[number]) =>
  orchestratorMigrations.slice(0, orchestratorMigrations.indexOf(migration));

/** Whether a release came with the migration. Its rows no longer show what the migration does to older ones. */
const wasReleasedWith = async (
  db: DataSource,
  { name }: (typeof orchestratorMigrations)[number],
) =>
  (await db.query<unknown[]>('SELECT 1 FROM migrations WHERE name = ?', [name]))
    .length > 0;

/** Every table and index exactly as SQLite stores it. */
const tableSql = (db: DataSource) =>
  db.query<unknown[]>(
    `SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name`,
  );

const appliedMigrations = async (db: DataSource) =>
  (
    (await db.query('SELECT name FROM migrations ORDER BY id')) as Array<{
      name: string;
    }>
  ).map(({ name }) => name);

const releaseFixtures = async () =>
  (await readdir(releasesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      label: name,
      path: join(releasesDirectory, name, 'orchestrator.sqlite'),
    }))
    .filter(({ path }) => existsSync(path));

describe('orchestrator migrations', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-migrations-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('applies every known migration to a fresh database', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      expect(await appliedMigrations(db)).toEqual(
        knownOrchestratorMigrationNames(),
      );
    } finally {
      await db.destroy();
    }
  });

  it('stores a new backup job with its defaults and accepts only known statuses', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson)
         VALUES ('backup', 'owner', 'Owner', '{}')`,
      );
      expect(await db.query('SELECT * FROM backup_jobs')).toEqual([
        expect.objectContaining({
          id: 'backup',
          status: 'queued',
          phase: 'awaiting_web_snapshot',
          bytesWritten: 0,
          estimatedBytes: null,
          fileName: null,
          error: null,
          stoppedDeviceIdsJson: '[]',
          skippedDevicesJson: '[]',
          notRestartedDevicesJson: '[]',
          startedAt: null,
          completedAt: null,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        }),
      ]);
      await expect(
        db.query(
          `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson, status)
           VALUES ('other', 'owner', 'Owner', '{}', 'paused')`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('stores egress gateways with their defaults and unique names, containers and route table slots', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      expect(await db.query('SELECT * FROM egress_gateways')).toEqual([
        {
          id: 'gateway',
          name: 'Office VPN',
          sourceType: 'container',
          containerName: 'gluetun',
          lastContainerId: null,
          egressNetworkName: 'rebroid-egress-gateway',
          gatewayIp: null,
          routeTableSlot: 0,
          lastExitIp: null,
          lastExitCountry: null,
          lastTestedAt: null,
          keepAttached: 0,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Office VPN', 'wireguard', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow('UNIQUE constraint failed: egress_gateways.name');
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'wireguard', 'rebroid-egress-other', 0)`,
        ),
      ).rejects.toThrow(
        'UNIQUE constraint failed: egress_gateways.routeTableSlot',
      );
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'gluetun', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow(
        'UNIQUE constraint failed: egress_gateways.containerName',
      );
      await expect(
        db.query(
          `INSERT INTO egress_gateways (id, name, sourceType, containerName, egressNetworkName, routeTableSlot)
           VALUES ('other', 'Home VPN', 'router', 'wireguard', 'rebroid-egress-other', 1)`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('lets a device refer only to an existing egress gateway and refuses to delete a gateway in use', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      const insertDevice = (id: string, gatewayId: string | null) =>
        db.query(
          `INSERT INTO android_devices
             (id, name, containerImage, containerName, networkName, volumeName, egressGatewayId, networkIp)
           VALUES (?, ?, 'redroid', ?, ?, ?, ?, '172.30.0.2')`,
          [
            id,
            id,
            `container-${id}`,
            `network-${id}`,
            `volume-${id}`,
            gatewayId,
          ],
        );
      await insertDevice('routed', 'gateway');
      await insertDevice('direct', null);
      expect(
        await db.query(
          'SELECT id, egressGatewayId, networkIp FROM android_devices ORDER BY id',
        ),
      ).toEqual([
        { id: 'direct', egressGatewayId: null, networkIp: '172.30.0.2' },
        { id: 'routed', egressGatewayId: 'gateway', networkIp: '172.30.0.2' },
      ]);
      await expect(insertDevice('unknown', 'missing')).rejects.toThrow(
        'FOREIGN KEY constraint failed',
      );
      await expect(
        db.query(`DELETE FROM egress_gateways WHERE id = 'gateway'`),
      ).rejects.toThrow('FOREIGN KEY constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('stores one unapplied automation run egress restore record per run and device', async () => {
    const db = await open(join(directory, 'fresh.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO automation_run_egress_restores (id, runId, deviceId, previousGatewayId)
         VALUES ('restore', 'run', 'device', NULL)`,
      );
      expect(
        await db.query('SELECT * FROM automation_run_egress_restores'),
      ).toEqual([
        {
          id: 'restore',
          runId: 'run',
          deviceId: 'device',
          previousGatewayId: null,
          applied: 0,
          createdAt: expect.any(String),
          appliedAt: null,
        },
      ]);
      expect(
        await db.query(
          `SELECT name FROM pragma_index_list('automation_run_egress_restores')
           WHERE name NOT LIKE 'sqlite_%' ORDER BY name`,
        ),
      ).toEqual([
        { name: 'automation_run_egress_restores_applied_run_idx' },
        { name: 'automation_run_egress_restores_run_device_idx' },
      ]);
      await expect(
        db.query(
          `INSERT INTO automation_run_egress_restores (id, runId, deviceId, previousGatewayId)
           VALUES ('again', 'run', 'device', 'gateway')`,
        ),
      ).rejects.toThrow('UNIQUE constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('matches the new egress tables to their entities', async () => {
    const db = await new DataSource({
      type: 'better-sqlite3',
      database: join(directory, 'entities.sqlite'),
      migrations: orchestratorMigrations,
      migrationsRun: true,
      entities: [EgressGateway, AutomationRunEgressRestore],
    }).initialize();
    try {
      const pending = await db.driver.createSchemaBuilder().log();
      expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  it('stores libvirt hosts with their defaults and accepts only known kinds', async () => {
    const db = await open(join(directory, 'libvirt-hosts.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('local', 'local', 'This host')`,
      );
      expect(await db.query('SELECT * FROM libvirt_hosts')).toEqual([
        {
          id: 'local',
          kind: 'local',
          name: 'This host',
          color: 'blue',
          enabled: 1,
          virtualMachines: 1,
          docker: 1,
          address: null,
          port: null,
          username: null,
          pinnedFingerprint: null,
          publicKey: null,
          sealedPrivateKey: null,
          pendingPublicKey: null,
          pendingSealedPrivateKey: null,
          keyAuthorized: 0,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
      await expect(
        db.query(
          `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('x', 'tcp', 'X')`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
      await expect(
        db.query(
          `INSERT INTO libvirt_hosts (id, kind, name, port) VALUES ('x', 'ssh', 'X', 65536)`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
    } finally {
      await db.destroy();
    }
  });

  it('keeps one agent authority, and an agent only for a host that exists', async () => {
    const db = await open(join(directory, 'host-agents.sqlite'), true);
    try {
      await db.query(
        `INSERT INTO agent_authority (id, certificate, sealedPrivateKey) VALUES (1, 'pem', '{}')`,
      );
      await expect(
        db.query(
          `INSERT INTO agent_authority (id, certificate, sealedPrivateKey) VALUES (2, 'pem', '{}')`,
        ),
      ).rejects.toThrow('CHECK constraint failed');
      await expect(
        db.query(`INSERT INTO host_agents (hostId) VALUES ('far')`),
      ).rejects.toThrow('FOREIGN KEY constraint failed');
      await db.query(
        `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('far', 'agent', 'Far')`,
      );
      await db.query(`INSERT INTO host_agents (hostId) VALUES ('far')`);
      await db.query(`DELETE FROM libvirt_hosts WHERE id = 'far'`);
      expect(await db.query('SELECT hostId FROM host_agents')).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  it('keeps local and SSH hosts, allows agent hosts and restores the older table exactly', async () => {
    const path = join(directory, 'ssh-hosts.sqlite');
    const added = orchestratorMigrations.indexOf(AddHostAgents1800000021000);
    const older = await open(
      path,
      true,
      orchestratorMigrations.slice(0, added),
    );
    const olderTables = await tableSql(older);
    await older.query(
      `INSERT INTO libvirt_hosts (id, kind, name, enabled, poolSize, createdAt, updatedAt)
       VALUES ('local', 'local', 'This host', 1, 3, '2026-01-01 10:00:00', '2026-01-02 10:00:00')`,
    );
    await older.query(
      `INSERT INTO libvirt_hosts
         (id, kind, name, enabled, poolSize, address, port, username, pinnedFingerprint,
          publicKey, sealedPrivateKey, pendingPublicKey, pendingSealedPrivateKey,
          keyAuthorized, createdAt, updatedAt)
       VALUES ('far', 'ssh', 'Far', 0, 4, 'kvm.example.com', 2222, 'root', 'SHA256:pin',
               'key', '{"sealed":1}', 'next', '{"sealed":2}',
               1, '2026-02-01 10:00:00.123', '2026-02-02 10:00:00.456')`,
    );
    await older.destroy();

    const db = await open(
      path,
      true,
      orchestratorMigrations.slice(0, added + 1),
    );
    const local = {
      id: 'local',
      kind: 'local',
      name: 'This host',
      enabled: 1,
      address: null,
      port: null,
      username: null,
      pinnedFingerprint: null,
      publicKey: null,
      sealedPrivateKey: null,
      pendingPublicKey: null,
      pendingSealedPrivateKey: null,
      keyAuthorized: 0,
      createdAt: '2026-01-01 10:00:00',
      updatedAt: '2026-01-02 10:00:00',
    };
    const far = {
      id: 'far',
      kind: 'ssh',
      name: 'Far',
      enabled: 0,
      address: 'kvm.example.com',
      port: 2222,
      username: 'root',
      pinnedFingerprint: 'SHA256:pin',
      publicKey: 'key',
      sealedPrivateKey: '{"sealed":1}',
      pendingPublicKey: 'next',
      pendingSealedPrivateKey: '{"sealed":2}',
      keyAuthorized: 1,
      createdAt: '2026-02-01 10:00:00.123',
      updatedAt: '2026-02-02 10:00:00.456',
    };
    try {
      expect(await db.query('SELECT * FROM libvirt_hosts ORDER BY id')).toEqual(
        [far, local],
      );
      expect(await db.query('SELECT * FROM host_agents')).toEqual([]);
      expect(await db.query('SELECT * FROM agent_authority')).toEqual([]);
      await db.query(
        `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('new', 'agent', 'New')`,
      );
      await db.query(
        `INSERT INTO host_agents (hostId) VALUES ('far'), ('new')`,
      );

      await db.undoLastMigration();

      expect(await tableSql(db)).toEqual(olderTables);
      expect(await db.query('SELECT * FROM libvirt_hosts ORDER BY id')).toEqual(
        [
          { ...far, poolSize: 3 },
          { ...local, poolSize: 3 },
        ],
      );
    } finally {
      await db.destroy();
    }
  });

  it('upgrades a v0.7.0 schema without changing its rows and reverts to it', async () => {
    const path = join(directory, 'v0.8.0.sqlite');
    const previous = await open(path, true, [
      InitializeSqliteSchema1800000009000,
    ]);
    const previousSchema = await schemaOf(previous);
    await previous.query(`INSERT INTO container_image_build_jobs
      (id,targetImage,baseImage,dockerfile,buildKind,status,phase,logTail,createdAt,updatedAt)
      VALUES ('old','test:target','test:base','FROM test:base','redroid_gapps_patch','succeeded','complete','previous log',datetime('now'),datetime('now'))`);
    await previous.query(
      `INSERT INTO android_devices (id, name, containerImage, containerName, networkName, volumeName)
       VALUES ('device', 'Device', 'redroid', 'container', 'network', 'volume')`,
    );
    await previous.query(
      `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger)
       VALUES ('run', 'workflow', 'owner', 'device', 'manual')`,
    );
    await previous.destroy();

    const db = await open(path, true);
    try {
      expect(
        await db.query(
          'SELECT workflow, logTail FROM container_image_build_jobs',
        ),
      ).toEqual([{ workflow: null, logTail: 'previous log' }]);
      expect(
        await db.query(
          'SELECT id, egressGatewayId, networkIp FROM android_devices',
        ),
      ).toEqual([{ id: 'device', egressGatewayId: null, networkIp: null }]);
      expect(await db.query('SELECT draft FROM automation_runs')).toEqual([
        { draft: 0 },
      ]);
      for (const name of [
        'automation_runs_owner_target_kind_created_idx',
        'automation_runs_attachment_history_idx',
      ]) {
        const [index] = (await db.query(
          'SELECT sql FROM sqlite_master WHERE name = ?',
          [name],
        )) as Array<{ sql: string }>;
        expect(index.sql).toContain(`LIKE 'ephemeral-%'`);
      }

      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES ('gateway', 'Office VPN', 'gluetun', 'rebroid-egress-gateway', 0)`,
      );
      await db.query(
        `INSERT INTO docker_volume_sizes (volumeName, sizeBytes, measuredAt)
         VALUES ('volume', 1024, datetime('now'))`,
      );
      // Undo every migration added since v0.8.0, then v0.8.0's own.
      const known = knownOrchestratorMigrationNames();
      const sinceV080 =
        known.length - known.indexOf('AddV080Schema1800000010000');
      for (let undone = 0; undone < sinceV080; undone += 1) {
        await db.undoLastMigration();
      }
      expect(await schemaOf(db)).toEqual(previousSchema);
      expect(await db.query('SELECT id FROM android_devices')).toEqual([
        { id: 'device' },
      ]);
      expect(await db.query('SELECT id FROM automation_runs')).toEqual([
        { id: 'run' },
      ]);
      expect(
        await db.query('SELECT logTail FROM container_image_build_jobs'),
      ).toEqual([{ logTail: 'previous log' }]);
    } finally {
      await db.destroy();
    }
  });

  it('gives the runs of a release to devices, and drops the runs of virtual machines on the way back', async () => {
    const runsOf = (db: DataSource) =>
      db.query(
        `SELECT id, status, targetKind, targetDeviceId FROM automation_runs ORDER BY id`,
      ) as Promise<Array<{ id: string; status: string }>>;
    const activeTargetIndex = async (db: DataSource) =>
      (await db.query(
        `SELECT sql FROM sqlite_master WHERE name = 'automation_runs_active_target_unique'`,
      )) as unknown;
    const fixtures = await releaseFixtures();
    for (const fixture of fixtures) {
      const copy = join(directory, `runs-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(
        copy,
        true,
        migrationsBefore(AddWorkflowRunTargetHost1800000022000),
      );
      const isNew = !(await wasReleasedWith(
        older,
        AddWorkflowRunTargetHost1800000022000,
      ));
      const released = await runsOf(older);
      const releasedIndex = await activeTargetIndex(older);
      await older.destroy();
      if (!isNew) continue;
      expect(released.map(({ status }) => status)).toEqual(
        expect.arrayContaining(['queued', 'running', 'success']),
      );

      const db = await open(copy, true, [
        ...migrationsBefore(AddWorkflowRunTargetHost1800000022000),
        AddWorkflowRunTargetHost1800000022000,
      ]);
      try {
        expect(await runsOf(db)).toEqual(released);
        expect(
          await db.query('SELECT DISTINCT targetHostId FROM automation_runs'),
        ).toEqual([{ targetHostId: '' }]);

        const addRun = (id: string, hostId: string) =>
          db.query(
            `INSERT INTO automation_runs
               (id, automationId, ownerUserId, targetKind, targetHostId, targetDeviceId, trigger, status)
             VALUES (?, 'workflow', 'owner', 'virtual-machine', ?, 'same-uuid', 'manual', 'running')`,
            [id, hostId],
          );
        await addRun('vm-a', 'a');
        await addRun('vm-b', 'b');
        await expect(addRun('vm-a-again', 'a')).rejects.toThrow('UNIQUE');
        await db.query(
          `INSERT INTO automation_run_events (id, runId, ownerUserId, sequence, type, message)
           VALUES ('event', 'vm-a', 'owner', 1, 'run.queued', 'Queued.')`,
        );

        await db.undoLastMigration();

        expect(await runsOf(db)).toEqual(released);
        expect(await activeTargetIndex(db)).toEqual(releasedIndex);
        expect(
          await db.query(
            `SELECT id FROM automation_run_events WHERE runId = 'vm-a'`,
          ),
        ).toEqual([]);
      } finally {
        await db.destroy();
      }
    }
  });

  it('gives the schedules of a release to devices, and drops the schedules of virtual machines on the way back', async () => {
    const schedules = (db: DataSource) =>
      db.query<Array<{ automationId: string }>>(
        'SELECT * FROM automation_triggers ORDER BY id',
      );
    const migration = AddWorkflowTriggerTargetHost1800000023000;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `schedules-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      const released = await schedules(older);
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;
      expect(released.length).toBeGreaterThan(0);

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        expect(await schedules(db)).toEqual(
          released.map((schedule) => ({
            ...schedule,
            targetKind: null,
            targetHostId: '',
          })),
        );
        await db.query(
          `INSERT INTO automation_triggers
             (id, ownerUserId, name, automationId, targetKind, targetHostId, targetDeviceId, triggerType, triggerConfigJson)
           VALUES ('vm', 'owner', 'Nightly', ?, 'virtual-machine', 'a', 'uuid', 'schedule', '{}')`,
          [released[0].automationId],
        );

        await db.undoLastMigration();

        expect(await schedules(db)).toEqual(released);
        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('gives the webhook listeners of a release to devices, and drops those of virtual machines on the way back', async () => {
    const listeners = (db: DataSource) =>
      db.query<Array<{ endpointId: string; workflowId: string }>>(
        'SELECT * FROM workflow_webhook_listeners ORDER BY id',
      );
    const migration = AddWorkflowWebhookListenerTarget1800000024000;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `listeners-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      const [workflow] = await older.query<Array<{ id: string }>>(
        'SELECT id FROM automations LIMIT 1',
      );
      await older.query(
        `INSERT INTO workflow_webhooks (id, ownerUserId, name, digest)
         VALUES ('endpoint', 'owner', 'Release', 'digest')`,
      );
      await older.query(
        `INSERT INTO workflow_webhook_listeners
           (id, endpointId, workflowId, targetDeviceId, definitionHash, configJson, revision, inputSecretsJson)
         VALUES ('phone', 'endpoint', ?, 'phone', 'hash', '{"targetDeviceId":"phone"}', 4, '{"pin":"sealed"}')`,
        [workflow.id],
      );
      const released = await listeners(older);
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        expect(await listeners(db)).toEqual(
          released.map((listener) => ({
            ...listener,
            targetKind: null,
            targetHostId: '',
          })),
        );
        await db.query(
          `INSERT INTO workflow_webhook_listeners
             (id, endpointId, workflowId, targetKind, targetHostId, targetDeviceId, definitionHash, configJson, inputSecretsJson)
           VALUES ('vm', 'endpoint', ?, 'virtual-machine', 'a', 'uuid', 'hash', '{}', '{}')`,
          [workflow.id],
        );

        await db.undoLastMigration();

        expect(await listeners(db)).toEqual(released);
        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('does not know what the agents of a release serve, and keeps them on the way back', async () => {
    const agents = (db: DataSource) =>
      db.query<object[]>('SELECT * FROM host_agents ORDER BY hostId');
    const migration = AddHostAgentServices1800000025000;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `agents-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      await older.query(
        `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('agent-host', 'agent', 'Far')`,
      );
      await older.query(
        `INSERT INTO host_agents (hostId, keyHash) VALUES ('agent-host', 'key')`,
      );
      const released = await agents(older);
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        expect(await agents(db)).toEqual(
          released.map((agent) => ({ ...agent, services: null })),
        );
        await db.query(`UPDATE host_agents SET services = '["libvirt"]'`);

        await db.undoLastMigration();

        expect(await agents(db)).toEqual(released);
        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('trusts no RDP certificate of a release’s machines, and keeps them on the way back', async () => {
    const machines = (db: DataSource) =>
      db.query<object[]>(
        'SELECT * FROM virtual_machine_metadata ORDER BY hostId, uuid',
      );
    const migration = AddVirtualMachineRdp1800000026000;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `rdp-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      await older.query(
        `INSERT INTO virtual_machine_metadata
           (hostId, uuid, tags, note, createdAt, updatedAt, lastSeenAt, checkedAt)
         VALUES ('a', 'uuid', '["prod"]', 'n', '2026-12-01', '2026-12-01', '2026-12-01', '2026-12-01')`,
      );
      const released = await machines(older);
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        expect(await machines(db)).toEqual(
          released.map((machine) => ({
            ...machine,
            rdpCertificate: null,
            rdpAddress: null,
          })),
        );
        await db.query(
          `UPDATE virtual_machine_metadata
           SET rdpCertificate = 'fingerprint', rdpAddress = '192.0.2.10'`,
        );

        await db.undoLastMigration();

        expect(await machines(db)).toEqual(released);
        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('links no remote desktop to a release’s machines, and keeps them on the way back', async () => {
    const machines = (db: DataSource) =>
      db.query<object[]>(
        'SELECT * FROM virtual_machine_metadata ORDER BY hostId, uuid',
      );
    const migration = AddVirtualMachineConnections1800000030000;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `connections-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      await older.query(
        `INSERT INTO virtual_machine_metadata
           (hostId, uuid, tags, note, createdAt, updatedAt, lastSeenAt, checkedAt)
         VALUES ('a', 'uuid', '["prod"]', 'n', '2026-12-01', '2026-12-01', '2026-12-01', '2026-12-01')`,
      );
      const released = await machines(older);
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        expect(await machines(db)).toEqual(
          released.map((machine) => ({ ...machine, connections: null })),
        );
        await db.query(
          `UPDATE virtual_machine_metadata SET connections = '[{"id":"one"}]'`,
        );

        await db.undoLastMigration();

        expect(await machines(db)).toEqual(released);
        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('adds no container workspace to a release, and removes the table on the way back', async () => {
    const migration = AddContainerWorkspaces1800000027000;
    const insert = `INSERT INTO container_workspaces
      (id, name, imageId, imageDigest, selkiesVersion, desiredState, networkName, subnet, address, homeVolume, memoryMb, cpus)
      VALUES (?, 'Browser', 'browser', 'sha256:a', '2.3.1', ?, 'network', ?, '10.213.0.2', 'home', 2048, 1.5)`;
    for (const fixture of await releaseFixtures()) {
      const copy = join(directory, `workspaces-${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const older = await open(copy, true, migrationsBefore(migration));
      const isNew = !(await wasReleasedWith(older, migration));
      const releasedTables = await tableSql(older);
      await older.destroy();
      if (!isNew) continue;

      const db = await open(copy, true, [
        ...migrationsBefore(migration),
        migration,
      ]);
      try {
        const rows = () =>
          db.query<object[]>(
            'SELECT id, ownerUserId, containerId, cpus, lastViewedAt, reservation FROM container_workspaces',
          );
        expect(await rows()).toEqual([]);
        await db.query(insert, ['one', 'stopped', '10.213.0.0/28']);
        expect(await rows()).toEqual([
          {
            id: 'one',
            ownerUserId: null,
            containerId: null,
            cpus: 1.5,
            lastViewedAt: null,
            reservation: null,
          },
        ]);
        await expect(
          db.query(insert, ['two', 'stopped', '10.213.0.0/28']),
        ).rejects.toThrow('UNIQUE');
        await expect(
          db.query(insert, ['two', 'paused', '10.213.0.16/28']),
        ).rejects.toThrow('CHECK');

        await db.undoLastMigration();

        expect(await tableSql(db)).toEqual(releasedTables);
      } finally {
        await db.destroy();
      }
    }
  });

  it('gives the container workspaces from before a template for everyone, and goes back', async () => {
    const migration = AddContainerWorkspaceTemplates1800000028000;
    const db = await open(
      join(directory, 'workspace-templates.sqlite'),
      true,
      migrationsBefore(migration),
    );
    const insert = `INSERT INTO container_workspaces
      (id, name, imageId, imageDigest, selkiesVersion, desiredState, networkName, subnet, address, homeVolume, memoryMb, cpus)
      VALUES (?, ?, ?, 'sha256:a', '2.3.1', 'stopped', 'network', ?, '10.213.0.2', 'home', ?, ?)`;
    for (const row of [
      ['one', 'One', 'browser', '10.213.0.0/28', 2048, 1.5],
      ['two', 'Two', 'browser', '10.213.0.16/28', 4096, 1],
      ['three', 'Three', 'ungoogled-chromium', '10.213.0.32/28', 1024, 0.5],
    ])
      await db.query(insert, row);
    const workspaces = (from: DataSource) =>
      from.query<Record<string, unknown>[]>(
        'SELECT * FROM container_workspaces ORDER BY id',
      );
    const before = await workspaces(db);
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(
      join(directory, 'workspace-templates.sqlite'),
      true,
      [...migrationsBefore(migration), migration],
    );
    try {
      const templates = await migrated.query<Record<string, unknown>[]>(
        'SELECT * FROM container_workspace_templates ORDER BY imageId',
      );
      const template = (name: string, imageId: string) => ({
        id: expect.any(String),
        name,
        description: '',
        enabled: 1,
        imageId,
        imageReference: null,
        home: 'kept',
        containersPerUser: 20,
        audience: 'everyone',
        groupIds: '[]',
        egressGatewayId: null,
        settings: expect.any(String),
        sealedEnvironment: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(templates).toEqual([
        template('Browser', 'browser'),
        template('Ungoogled chromium', 'ungoogled-chromium'),
      ]);
      // Large enough for the largest of each part.
      expect(JSON.parse(String(templates[0].settings))).toEqual({
        memoryMb: 4096,
        cpus: 1.5,
        idleMinutes: null,
        clipboard: true,
        uploads: true,
        network: { internet: true, localNetworks: [] },
        appArguments: '',
        command: [],
      });

      const templateOf: Record<string, unknown> = Object.fromEntries(
        templates.map(({ id, imageId }) => [String(imageId), id]),
      );
      expect(await workspaces(migrated)).toEqual(
        before.map((workspace) => ({
          ...workspace,
          templateId: templateOf[String(workspace.imageId)],
          imageReference: null,
          keepHome: 1,
          idleMinutes: null,
          clipboard: 1,
          uploads: 1,
          allowInternet: 1,
          allowCidrs: '[]',
          egressGatewayId: null,
        })),
      );
      await expect(
        migrated.query(
          `UPDATE container_workspace_templates SET imageReference = 'example/app'`,
        ),
      ).rejects.toThrow('CHECK');
      await expect(
        migrated.query(
          `UPDATE container_workspace_templates SET egressGatewayId = 'gone'`,
        ),
      ).rejects.toThrow('FOREIGN KEY');

      await migrated.undoLastMigration();

      expect(await workspaces(migrated)).toEqual(before);
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('adds the remote desktops with checked protocols and ports, and goes back', async () => {
    const migration = AddRemoteDesktops1800000029000;
    const file = join(directory, 'remote-desktops.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      const insert = `INSERT INTO remote_desktops (id, ownerUserId, name, protocol, host, port)
        VALUES (?, 'alice', 'Office PC', ?, 'pc.test', ?)`;
      await migrated.query(insert, ['one', 'ssh', 22]);
      expect(await migrated.query('SELECT * FROM remote_desktops')).toEqual([
        {
          id: 'one',
          ownerUserId: 'alice',
          name: 'Office PC',
          protocol: 'ssh',
          host: 'pc.test',
          port: 22,
          identity: null,
          lastOpenedAt: null,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
      for (const refused of [
        ['two', 'telnet', 23],
        ['two', 'vnc', 0],
        ['two', 'vnc', 65_536],
      ])
        await expect(migrated.query(insert, refused)).rejects.toThrow('CHECK');

      await migrated.undoLastMigration();

      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('gives files out of the container workspaces that take them, and goes back', async () => {
    const migration = AddContainerWorkspaceDownloads1800000032000;
    const file = join(directory, 'workspace-downloads.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    for (const [id, uploads] of [
      ['closed', 0],
      ['open', 1],
    ])
      await db.query(
        `INSERT INTO container_workspaces
          (id, name, imageId, imageDigest, selkiesVersion, desiredState, networkName, subnet, address, homeVolume, memoryMb, cpus, uploads)
         VALUES (?, 'One', 'browser', '', '', 'stopped', 'n', ?, '10.213.0.2', 'v', 512, 1, ?)`,
        [id, `10.213.${uploads}.0/28`, uploads],
      );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          'SELECT id, downloads FROM container_workspaces ORDER BY id',
        ),
      ).toEqual([
        { id: 'closed', downloads: 0 },
        { id: 'open', downloads: 1 },
      ]);
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('keeps remote desktops when saved sign-ins are added, and undoes it', async () => {
    const migration = AddSavedSignIns1800000033000;
    const file = join(directory, 'saved-sign-ins.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO remote_desktops (id, ownerUserId, name, protocol, host, port)
       VALUES ('pc', 'alice', 'PC', 'rdp', 'pc.test', 3389)`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          'SELECT id, host, username, options FROM remote_desktops',
        ),
      ).toEqual([{ id: 'pc', host: 'pc.test', username: '', options: '{}' }]);
      await migrated.query(
        `INSERT INTO saved_sign_ins VALUES ('s', 'alice', 'Mine', 'ada', '', 'none', NULL, 0, 0)`,
      );
      await migrated.query(
        `INSERT INTO saved_sign_in_uses VALUES ('alice', 'pc', 'x', 's')`,
      );
      await migrated.query('DELETE FROM saved_sign_ins');
      expect(await migrated.query('SELECT * FROM saved_sign_in_uses')).toEqual(
        [],
      );
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('keeps workspace templates when image registries are added, and undoes it', async () => {
    const migration = AddWorkspaceRegistries1800000034000;
    const file = join(directory, 'workspace-registries.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO container_workspace_templates
         (id, name, imageId, home, containersPerUser, audience, settings)
       VALUES ('t', 'Browser', 'browser', 'kept', 1, 'everyone', '{}')`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          'SELECT id, imageId FROM container_workspace_templates',
        ),
      ).toEqual([{ id: 't', imageId: 'browser' }]);
      const add = (id: string) =>
        migrated.query(
          `INSERT INTO container_workspace_registries VALUES (?, 'https://a.test', '{}', 0, 0)`,
          [id],
        );
      await add('a');
      await expect(add('b')).rejects.toThrow('UNIQUE');
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('chooses no color for what is there, and forgets the colors on the way back', async () => {
    const migration = AddMachineColors1800000035000;
    const file = join(directory, 'machine-colors.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO virtual_machine_metadata (hostId, uuid, tags, note, lastSeenAt, checkedAt)
       VALUES ('local', 'vm', '[]', '', 0, 0)`,
    );
    await db.query(
      `INSERT INTO container_workspace_templates
         (id, name, imageId, home, containersPerUser, audience, settings)
       VALUES ('t', 'Browser', 'browser', 'kept', 1, 'everyone', '{}')`,
    );
    await db.query(
      `INSERT INTO container_workspaces
        (id, name, imageId, imageDigest, selkiesVersion, desiredState, networkName, subnet, address, homeVolume, memoryMb, cpus)
       VALUES ('one', 'One', 'browser', '', '', 'stopped', 'n', '10.213.0.0/28', '10.213.0.2', 'v', 512, 1)`,
    );
    await db.query(
      `INSERT INTO remote_desktops (id, ownerUserId, name, protocol, host, port)
       VALUES ('pc', 'alice', 'PC', 'rdp', 'pc.test', 3389)`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      for (const table of [
        'virtual_machine_metadata',
        'container_workspaces',
        'container_workspace_templates',
        'remote_desktops',
      ]) {
        expect(await migrated.query(`SELECT color FROM ${table}`)).toEqual([
          { color: null },
        ]);
        await migrated.query(`UPDATE ${table} SET color = 'blue'`);
      }
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('indexes the workflow runs that are there, and drops the index on the way back', async () => {
    const migration = AddWorkflowRunHistoryIndex1800000036000;
    const file = join(directory, 'run-history-index.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger)
       VALUES ('run', 'workflow', 'owner', 'device', 'manual')`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          `SELECT id FROM automation_runs
           INDEXED BY automation_runs_owner_kind_started_idx
           WHERE ownerUserId = 'owner' AND (automationId LIKE 'ephemeral-%') = 0`,
        ),
      ).toEqual([{ id: 'run' }]);
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('turns templates that asked the user into ones that keep files, and lets go of the overrides', async () => {
    const migration = AddContainerWorkspaceOverrides1800000031000;
    const file = join(directory, 'workspace-overrides.sqlite');
    const db = await open(file, true, migrationsBefore(migration));
    for (const home of ['kept', 'temporary', 'user-choice'])
      await db.query(
        `INSERT INTO container_workspace_templates
           (id, name, imageId, home, containersPerUser, audience, settings)
         VALUES (?, ?, 'browser', ?, 1, 'everyone', '{}')`,
        [home, home, home],
      );
    await db.query(
      `INSERT INTO container_workspaces
        (id, name, imageId, imageDigest, selkiesVersion, desiredState, networkName, subnet, address, homeVolume, memoryMb, cpus, keepHome)
       VALUES ('one', 'One', 'browser', '', '', 'stopped', 'n', '10.213.0.0/28', '10.213.0.2', 'v', 512, 1, 0)`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          'SELECT id, home FROM container_workspace_templates ORDER BY id',
        ),
      ).toEqual([
        { id: 'kept', home: 'kept' },
        { id: 'temporary', home: 'temporary' },
        { id: 'user-choice', home: 'kept' },
      ]);
      expect(
        await migrated.query(
          'SELECT keepHome, cleanRun, ownIdleMinutes FROM container_workspaces',
        ),
      ).toEqual([{ keepHome: 0, cleanRun: 0, ownIdleMinutes: null }]);
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('gives the hosts there are a colour each, the own one first', async () => {
    const file = join(directory, 'host-colors.sqlite');
    const migration = AddHostColors1800000041000;
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name, createdAt)
       VALUES ('b', 'ssh', 'B', '2026-02-01 00:00:00'),
              ('a', 'agent', 'A', '2026-01-01 00:00:00'),
              ('local', 'local', 'This host', '2026-03-01 00:00:00')`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query('SELECT id, color FROM libvirt_hosts ORDER BY id'),
      ).toEqual([
        { id: 'a', color: 'orange' },
        { id: 'b', color: 'violet' },
        { id: 'local', color: 'blue' },
      ]);
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('keeps the virtual machines and Docker of every host on', async () => {
    const file = join(directory, 'host-features.sqlite');
    const migration = AddHostFeatures1800000042000;
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('a', 'agent', 'A')`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(
        await migrated.query(
          'SELECT id, virtualMachines, docker FROM libvirt_hosts',
        ),
      ).toEqual([{ id: 'a', virtualMachines: 1, docker: 1 }]);
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('forgets the task that updated containers by itself, with its alerts', async () => {
    const file = join(directory, 'automatic-updates.sqlite');
    const migration = RemoveContainerAutomaticUpdates1800000040000;
    const db = await open(file, true, migrationsBefore(migration));
    await db.query(
      `INSERT INTO scheduled_tasks (id, name, enabled, kind, predefinedKey, cronExpression, actionType)
       VALUES ('update', 'Update containers', 1, 'predefined', 'update-containers', '30 1 * * *', 'update_containers'),
              ('own', 'Mine', 1, 'custom', NULL, '30 1 * * *', 'update_containers'),
              ('prune', 'Prune', 1, 'custom', NULL, '30 1 * * *', 'prune_images')`,
    );
    await db.query(
      `INSERT INTO alerts (id, kind, hostId, target, startedAt)
       VALUES ('update', 'container.update', 'local', 'db', datetime('now')),
              ('failed', 'container.failed', 'local', 'db', datetime('now'))`,
    );
    await db.query(
      `INSERT INTO alert_rules (kind, enabled)
       VALUES ('container.update', 0), ('container.failed', 0)`,
    );
    const tablesBefore = await tableSql(db);
    await db.destroy();

    const migrated = await open(file, true, [
      ...migrationsBefore(migration),
      migration,
    ]);
    try {
      expect(await migrated.query('SELECT id FROM scheduled_tasks')).toEqual([
        { id: 'prune' },
      ]);
      expect(await migrated.query('SELECT id FROM alerts')).toEqual([
        { id: 'failed' },
      ]);
      expect(await migrated.query('SELECT kind FROM alert_rules')).toEqual([
        { kind: 'container.failed' },
      ]);
      expect(await tableNames(migrated)).not.toContain(
        'container_automatic_updates',
      );
      await migrated.undoLastMigration();
      expect(await tableSql(migrated)).toEqual(tablesBefore);
    } finally {
      await migrated.destroy();
    }
  });

  it('migrates every committed release fixture to the current schema and keeps its rows', async () => {
    const fixtures = await releaseFixtures();
    expect(fixtures.length).toBeGreaterThan(0);

    const fresh = await open(join(directory, 'fresh.sqlite'), true);
    const currentSchema = await schemaOf(fresh);
    await fresh.destroy();

    for (const fixture of fixtures) {
      const copy = join(directory, `${fixture.label}.sqlite`);
      await copyFile(fixture.path, copy);
      const original = await open(copy, false);
      const before = await rowCounts(original);
      await original.destroy();
      const { migrations: recorded, ...releaseRows } = before;
      expect(recorded).toBeGreaterThan(0);
      expect(Object.values(releaseRows).some((count) => count > 0)).toBe(true);

      const migrated = await open(copy, true);
      try {
        expect(await appliedMigrations(migrated)).toEqual(
          knownOrchestratorMigrationNames(),
        );
        expect(await rowCounts(migrated)).toMatchObject(releaseRows);
        expect(await schemaOf(migrated)).toEqual(currentSchema);
      } finally {
        await migrated.destroy();
      }
    }
  });
});
