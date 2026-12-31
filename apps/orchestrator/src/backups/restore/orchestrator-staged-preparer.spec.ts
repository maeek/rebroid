import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import {
  knownOrchestratorMigrationNames,
  orchestratorMigrations,
} from '../../database/migrations';
import { prepareStagedOrchestratorDatabase } from './orchestrator-staged-preparer';

const releasesDirectory = join(__dirname, '../../../test/fixtures/releases');
const fixtureImage = 'rebroid/redroid:14.0.0-gapps';
const signal = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const banking = '9e7c4a10-2b8d-4d3e-8f60-1a2b3c4d5e02';
const scratch = 'c41d5e6f-7a8b-4c9d-a0e1-f2a3b4c5d603';

const releaseFixtures = async () =>
  (await readdir(releasesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      label: name,
      path: join(releasesDirectory, name, 'orchestrator.sqlite'),
    }))
    .filter(({ path }) => existsSync(path));

const query = async <T = Record<string, unknown>>(
  database: string,
  sql: string,
  migrate = false,
) => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database,
    fileMustExist: true,
    ...(migrate
      ? { migrations: orchestratorMigrations, migrationsRun: true }
      : {}),
  }).initialize();
  try {
    return (await db.query(sql)) as T[];
  } finally {
    await db.destroy();
  }
};

describe('prepareStagedOrchestratorDatabase', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-staged-orchestrator-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const stage = async (label: string) => {
    const fixture = (await releaseFixtures()).find(
      (candidate) => candidate.label === label,
    );
    if (!fixture) throw new Error(`Missing release fixture ${label}.`);
    const staged = join(directory, `${label}.sqlite`);
    await copyFile(fixture.path, staged);
    return staged;
  };

  it('migrates a v0.7.0 database and lists its devices under the current resource prefix', async () => {
    const staged = await stage('v0.7.0');

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(summary.appliedMigrations).toEqual(
      knownOrchestratorMigrationNames().slice(1),
    );
    expect(summary.devices).toEqual([
      {
        id: banking,
        name: 'Banking',
        ownerUserId: 'fixture-owner',
        containerImage: fixtureImage,
        volumes: [
          {
            volumeName: 'restored-data-9e7c4a102b8d-default',
            profiles: ['default'],
          },
        ],
        imageMissing: false,
      },
      {
        id: scratch,
        name: 'Scratch',
        ownerUserId: 'fixture-other-owner',
        containerImage: fixtureImage,
        volumes: [],
        imageMissing: false,
      },
      {
        id: signal,
        name: 'Signal',
        ownerUserId: 'fixture-owner',
        containerImage: fixtureImage,
        volumes: [
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-default',
            profiles: ['default'],
          },
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-work',
            profiles: ['Work', 'work'],
          },
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-travel',
            profiles: ['Travel'],
          },
        ],
        imageMissing: false,
      },
    ]);
    expect(
      await query(staged, 'SELECT name FROM migrations ORDER BY id'),
    ).toEqual(knownOrchestratorMigrationNames().map((name) => ({ name })));
  });

  it('looks for files of image builds in the uploads directory of this host', async () => {
    const staged = await stage('v0.7.0');
    const id = '0b9c1d2e-0000-4000-8000-000000000001';
    const db = await new DataSource({
      type: 'better-sqlite3',
      database: staged,
    }).initialize();
    await db.query(
      `INSERT INTO container_image_build_context_files
         (id, originalName, contextPath, storedPath, sizeBytes, sha256)
       VALUES (?, 'setup.sh', 'setup.sh', ?, 5, ?)`,
      [id, `/srv/old host/image-build-context/${id}.context`, 'a'.repeat(64)],
    );
    await db.destroy();

    await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/data/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        'SELECT id, originalName, storedPath FROM container_image_build_context_files',
      ),
    ).toEqual([
      {
        id,
        originalName: 'setup.sh',
        storedPath: `/data/uploads/image-build-context/${id}.context`,
      },
    ]);
  });

  it('stops every device, forgets its container and names its resources under the current prefix', async () => {
    const staged = await stage('v0.7.0');

    await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        `SELECT id, status, lifecycleStage, containerId, appliedRendering,
                recreateContainerOnNextStart, failure,
                containerName, networkName, volumeName
         FROM android_devices ORDER BY name`,
      ),
    ).toEqual([
      {
        id: banking,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-9e7c4a102b8d',
        networkName: 'restored-net-9e7c4a102b8d',
        volumeName: 'restored-data-9e7c4a102b8d-default',
      },
      {
        id: scratch,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-c41d5e6f7a8b',
        networkName: 'restored-net-c41d5e6f7a8b',
        volumeName: 'restored-data-c41d5e6f7a8b-default',
      },
      {
        id: signal,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-6b3f0d2a4c1e',
        networkName: 'restored-net-6b3f0d2a4c1e',
        volumeName: 'restored-data-6b3f0d2a4c1e-default',
      },
    ]);
    expect(
      await query(staged, 'SELECT DISTINCT statusMessage FROM android_devices'),
    ).toEqual([
      {
        statusMessage:
          'Application is stopped. A new container will be created on next start.',
      },
    ]);
    expect(
      await query(staged, 'SELECT * FROM android_device_lifecycle_jobs'),
    ).toEqual([]);
  });

  it('flags devices whose runtime image is missing on this host as needing a rebuild', async () => {
    const staged = await stage('v0.7.0');
    const checked: string[] = [];

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      uploadsDir: '/app/uploads',
      imageExists: async (ref) => {
        checked.push(ref);
        return ref !== fixtureImage;
      },
    });

    expect(checked).toEqual([fixtureImage]);
    expect(summary.devices.map(({ imageMissing }) => imageMissing)).toEqual([
      true,
      true,
      true,
    ]);
    const rows = await query<{
      status: string;
      statusMessage: string;
      failure: string;
    }>(staged, 'SELECT status, statusMessage, failure FROM android_devices');
    for (const row of rows) {
      expect(row.status).toBe('stopped');
      expect(row.statusMessage).toBe(
        'Runtime image missing on this host. Rebuild it, then start the app.',
      );
      expect(JSON.parse(row.failure)).toEqual({
        code: 'runtime_image_missing',
        operation: 'start',
        stage: 'stopped',
        retryable: true,
        technical: `Image ${fixtureImage} is not on this host after a restore.`,
        exitCode: null,
        occurredAt: expect.any(String),
        cause: null,
      });
    }
  });

  it('marks active automation runs as interrupted and keeps run IDs and event order', async () => {
    const staged = await stage('v0.7.0');
    const eventsBefore = await query(
      staged,
      'SELECT id, runId, sequence, type FROM automation_run_events ORDER BY runId, sequence',
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(summary.interruptedRuns).toBe(2);
    expect(
      await query(
        staged,
        'SELECT id, status, error, lastEventSequence, completedAt IS NOT NULL AS completed FROM automation_runs ORDER BY id',
      ),
    ).toEqual([
      {
        id: 'run-completed',
        status: 'success',
        error: null,
        lastEventSequence: 3,
        completed: 1,
      },
      {
        id: 'run-queued',
        status: 'failed',
        error: 'Automation stopped because Rebroid was restored from a backup.',
        lastEventSequence: 1,
        completed: 1,
      },
      {
        id: 'run-running',
        status: 'failed',
        error: 'Automation stopped because Rebroid was restored from a backup.',
        lastEventSequence: 3,
        completed: 1,
      },
    ]);
    const eventsAfter = await query<{
      runId: string;
      sequence: number;
      type: string;
      message: string;
    }>(
      staged,
      'SELECT id, runId, sequence, type, message FROM automation_run_events ORDER BY runId, sequence',
    );
    expect(eventsAfter).toEqual(
      expect.arrayContaining(
        eventsBefore.map((event) => expect.objectContaining(event as object)),
      ),
    );
    expect(
      eventsAfter
        .filter(({ type }) => type === 'run.failed')
        .map(({ runId, sequence, message }) => ({ runId, sequence, message })),
    ).toEqual([
      {
        runId: 'run-queued',
        sequence: 1,
        message:
          'Automation stopped because Rebroid was restored from a backup.',
      },
      {
        runId: 'run-running',
        sequence: 3,
        message:
          'Automation stopped because Rebroid was restored from a backup.',
      },
    ]);
  });

  it('marks external devices as needing to be attached again', async () => {
    const staged = await stage('v0.7.0');

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(summary.externalDevices).toEqual([
      { id: 'external-pixel-8', name: 'Pixel 8' },
    ]);
    const [device] = await query<{
      attemptId: string | null;
      connection: string;
      trustDigest: string | null;
    }>(
      staged,
      'SELECT attemptId, connection, trustDigest FROM external_android_devices',
    );
    expect(device.attemptId).toBeNull();
    expect(device.trustDigest).toBe('f'.repeat(64));
    expect(JSON.parse(device.connection)).toEqual({
      displaySize: { width: 1080, height: 2400 },
      profile: {
        manufacturer: 'Google',
        model: 'Pixel 8',
        androidRelease: '16',
        sdk: '36',
      },
      attemptId: null,
      attachmentId: null,
      state: 'disconnected',
      failure: 'verification_required',
      observedAt: null,
    });
  });

  it('stops the container workspaces and names their resources under the prefix of this host', async () => {
    const staged = await stage('v0.7.0');
    await query(
      staged,
      `INSERT INTO container_workspaces
         (id, name, ownerUserId, imageId, imageDigest, selkiesVersion, desiredState, containerId,
          networkName, subnet, address, homeVolume, memoryMb, cpus, reservation, keepHome, cleanRun)
       VALUES ('one', 'Browser', 'fixture-owner', 'browser', 'sha256:a', '2.3.1', 'running', 'container',
               'rebroid-workspace-one', '10.213.0.0/28', '10.213.0.2', 'rebroid-workspace-home-one',
               2048, 1, 'starting', 1, 1),
              ('two', 'Desktop', 'fixture-owner', 'desktop', 'sha256:a', '2.3.1', 'stopped', NULL,
               'rebroid-workspace-two', '10.213.0.16/28', '10.213.0.18', 'rebroid-workspace-temp-two',
               2048, 1, NULL, 0, 0)`,
      true,
    );

    const { workspaces } = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'other',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });
    expect(workspaces).toEqual([
      {
        id: 'one',
        name: 'Browser',
        homeVolume: 'other-workspace-home-one',
      },
      { id: 'two', name: 'Desktop', homeVolume: null },
    ]);

    expect(
      await query(
        staged,
        `SELECT id, ownerUserId, desiredState, containerId, reservation, cleanRun, networkName, homeVolume
         FROM container_workspaces ORDER BY id`,
      ),
    ).toEqual([
      {
        id: 'one',
        ownerUserId: 'fixture-owner',
        desiredState: 'stopped',
        containerId: null,
        reservation: null,
        cleanRun: 0,
        networkName: 'other-workspace-one',
        homeVolume: 'other-workspace-home-one',
      },
      {
        id: 'two',
        ownerUserId: 'fixture-owner',
        desiredState: 'stopped',
        containerId: null,
        reservation: null,
        cleanRun: 0,
        networkName: 'other-workspace-two',
        homeVolume: 'other-workspace-temp-two',
      },
    ]);
  });

  it('keeps the remote desktops with the identities they are trusted with', async () => {
    const staged = await stage('v0.7.0');
    await query(
      staged,
      `INSERT INTO remote_desktops (id, ownerUserId, name, protocol, host, port, identity)
       VALUES ('one', 'fixture-owner', 'Office PC', 'rdp', 'pc.test', 3389, 'fingerprint')`,
      true,
    );

    await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        'SELECT id, ownerUserId, host, port, identity FROM remote_desktops',
      ),
    ).toEqual([
      {
        id: 'one',
        ownerUserId: 'fixture-owner',
        host: 'pc.test',
        port: 3389,
        identity: 'fingerprint',
      },
    ]);
  });

  it('clears host-local caches, backup jobs and active image builds of an already migrated database', async () => {
    const staged = await stage('v0.7.0');
    await query(
      staged,
      `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson, status)
       VALUES ('backup-running', 'fixture-owner', 'Owner', '{}', 'running')`,
      true,
    );
    await query(
      staged,
      `INSERT INTO docker_volume_sizes (volumeName, sizeBytes, measuredAt)
       VALUES ('rebroid-data-6b3f0d2a4c1e-default', 1024, datetime('now'))`,
    );
    await query(
      staged,
      `INSERT INTO container_image_build_jobs
         (id, targetImage, baseImage, status, dockerfile, logTail)
       VALUES ('build-running', 'local/custom:1', 'redroid/redroid:14.0.0-latest',
               'running', 'FROM redroid/redroid:14.0.0-latest', 'Building.')`,
    );

    await query(
      staged,
      `INSERT INTO virtual_machine_claims (hostId, uuid, origin)
       VALUES ('nas', 'a0000000-0000-4000-8000-000000000001', 'observed')`,
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(summary.appliedMigrations).toEqual([]);
    for (const table of [
      'virtual_machine_claims',
      'backup_jobs',
      'docker_volume_sizes',
      'container_image_runtime_metadata',
    ]) {
      expect(await query(staged, `SELECT * FROM ${table}`)).toEqual([]);
    }
    expect(
      await query(
        staged,
        `SELECT id, status, error, logTail, finishedAt IS NOT NULL AS finished
         FROM container_image_build_jobs ORDER BY id`,
      ),
    ).toEqual([
      {
        id: 'build-gapps-14',
        status: 'succeeded',
        error: null,
        logTail: 'Build completed.',
        finished: 1,
      },
      {
        id: 'build-running',
        status: 'failed',
        error: 'Build interrupted by a restore.',
        logTail: 'Building.\nBuild failed: Build interrupted by a restore.',
        finished: 1,
      },
    ]);
    expect(
      await query(staged, 'SELECT id FROM container_image_build_recipes'),
    ).toEqual([{ id: 'recipe-gapps-14' }]);
  });

  const addGateway = (
    staged: string,
    gateway: { id: string; name: string; slot: number },
  ) =>
    query(
      staged,
      `INSERT INTO egress_gateways
         (id, name, containerName, lastContainerId, egressNetworkName, gatewayIp, routeTableSlot,
          lastExitIp, lastExitCountry)
       VALUES ('${gateway.id}', '${gateway.name}', 'vpn-${gateway.slot}', 'container-${gateway.slot}',
               'rebroid-egress-${gateway.slot}', '172.30.${gateway.slot}.2', ${gateway.slot},
               '203.0.113.${gateway.slot}', 'NL')`,
      true,
    );

  it('keeps routed devices on their gateway and forgets the source host containers and addresses', async () => {
    const staged = await stage('v0.7.0');
    await addGateway(staged, {
      id: 'gateway-nl',
      name: 'Netherlands',
      slot: 1,
    });
    await query(
      staged,
      `UPDATE android_devices SET egressGatewayId = 'gateway-nl', networkIp = '172.18.0.2'
       WHERE id = '${signal}'`,
    );
    await query(
      staged,
      `UPDATE android_devices SET networkIp = '172.19.0.2' WHERE id = '${banking}'`,
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        'SELECT id, egressGatewayId, networkIp FROM android_devices ORDER BY name',
      ),
    ).toEqual([
      { id: banking, egressGatewayId: null, networkIp: null },
      { id: scratch, egressGatewayId: null, networkIp: null },
      { id: signal, egressGatewayId: 'gateway-nl', networkIp: null },
    ]);
    expect(
      await query(
        staged,
        `SELECT id, name, containerName, lastContainerId, egressNetworkName, routeTableSlot,
                lastExitIp
         FROM egress_gateways`,
      ),
    ).toEqual([
      {
        id: 'gateway-nl',
        name: 'Netherlands',
        containerName: 'vpn-1',
        lastContainerId: null,
        // Named under this host's resource prefix, like the device networks.
        egressNetworkName: 'restored-egress-gatewaynl',
        routeTableSlot: 1,
        lastExitIp: '203.0.113.1',
      },
    ]);
    expect(summary.egressRoutes).toEqual([
      {
        id: signal,
        name: 'Signal',
        gatewayName: 'Netherlands',
        containerName: 'vpn-1',
      },
    ]);
  });

  it('keeps the key of each host agent, clears open tokens and lists the agent hosts', async () => {
    const staged = await stage('v0.7.0');
    await query(
      staged,
      `INSERT INTO libvirt_hosts (id, kind, name)
       VALUES ('local', 'local', 'This host'), ('far', 'agent', 'Lab server'), ('new', 'agent', 'Annex')`,
      true,
    );
    await query(
      staged,
      `INSERT INTO host_agents (hostId, keyHash, enrolmentTokenHash, enrolmentExpiresAt, enrolmentKeyHash)
       VALUES ('far', 'key', 'token-far', '2026-12-22 10:00:00.000', 'next-key'),
              ('new', NULL, 'token-new', '2026-12-22 10:00:00.000', NULL)`,
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    const cleared = {
      enrolmentTokenHash: null,
      enrolmentExpiresAt: null,
      enrolmentKeyHash: null,
      services: null,
    };
    expect(
      await query(staged, 'SELECT * FROM host_agents ORDER BY hostId'),
    ).toEqual([
      { hostId: 'far', keyHash: 'key', ...cleared },
      { hostId: 'new', keyHash: null, ...cleared },
    ]);
    expect(summary.agentHosts).toEqual([
      { id: 'new', name: 'Annex' },
      { id: 'far', name: 'Lab server' },
    ]);
  });

  it('returns an SSH host with its keys and its pinned host key, as in the backup', async () => {
    const staged = await stage('v0.7.0');
    await query(
      staged,
      `INSERT INTO libvirt_hosts
         (id, kind, name, address, port, username, pinnedFingerprint, publicKey,
          sealedPrivateKey, pendingPublicKey, pendingSealedPrivateKey, keyAuthorized)
       VALUES ('kvm', 'ssh', 'KVM', 'kvm.example.com', 22, 'root', 'SHA256:pin', 'key',
               '{"sealed":1}', 'next', '{"sealed":2}', 1)`,
      true,
    );
    await query(
      staged,
      `INSERT INTO host_agents (hostId, enrolmentTokenHash, enrolmentExpiresAt)
       VALUES ('kvm', 'token', '2026-12-22 10:00:00.000')`,
    );
    const before = await query(staged, 'SELECT * FROM libvirt_hosts');

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(await query(staged, 'SELECT * FROM libvirt_hosts')).toEqual(before);
    expect(
      await query(staged, 'SELECT enrolmentTokenHash FROM host_agents'),
    ).toEqual([{ enrolmentTokenHash: null }]);
    expect(summary.agentHosts).toEqual([]);
  });

  const addEgressRestore = (
    staged: string,
    record: {
      id: string;
      runId: string;
      deviceId: string;
      previousGatewayId: string | null;
      createdAt: string;
      applied?: boolean;
    },
  ) =>
    query(
      staged,
      `INSERT INTO automation_run_egress_restores
         (id, runId, deviceId, previousGatewayId, applied, createdAt)
       VALUES ('${record.id}', '${record.runId}', '${record.deviceId}',
               ${record.previousGatewayId ? `'${record.previousGatewayId}'` : 'NULL'},
               ${record.applied ? 1 : 0}, '${record.createdAt}')`,
    );

  it('puts devices back on the route they had before an interrupted run switched it', async () => {
    const staged = await stage('v0.7.0');
    await addGateway(staged, {
      id: 'gateway-nl',
      name: 'Netherlands',
      slot: 1,
    });
    await addGateway(staged, {
      id: 'gateway-us',
      name: 'United States',
      slot: 2,
    });
    await query(
      staged,
      `UPDATE android_devices SET egressGatewayId = CASE id
         WHEN '${signal}' THEN 'gateway-us'
         WHEN '${banking}' THEN 'gateway-nl'
         WHEN '${scratch}' THEN 'gateway-nl'
       END`,
    );
    // Signal was on Netherlands, Banking was Direct.
    await addEgressRestore(staged, {
      id: 'restore-signal',
      runId: 'run-running',
      deviceId: signal,
      previousGatewayId: 'gateway-nl',
      createdAt: '2026-01-01 10:00:00',
    });
    await addEgressRestore(staged, {
      id: 'restore-banking',
      runId: 'run-running',
      deviceId: banking,
      previousGatewayId: null,
      createdAt: '2026-01-01 10:00:01',
    });
    // Scratch: Direct, then a first run moved it to United States, then a second run to Netherlands.
    await addEgressRestore(staged, {
      id: 'restore-scratch-first',
      runId: 'run-queued',
      deviceId: scratch,
      previousGatewayId: null,
      createdAt: '2026-01-01 09:00:00',
    });
    await addEgressRestore(staged, {
      id: 'restore-scratch-second',
      runId: 'run-running',
      deviceId: scratch,
      previousGatewayId: 'gateway-us',
      createdAt: '2026-01-01 10:00:02',
    });
    // Already applied when its run finished: never applied twice.
    await addEgressRestore(staged, {
      id: 'restore-done',
      runId: 'run-completed',
      deviceId: signal,
      previousGatewayId: null,
      createdAt: '2026-01-01 08:00:00',
      applied: true,
    });

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        'SELECT id, egressGatewayId FROM android_devices ORDER BY name',
      ),
    ).toEqual([
      { id: banking, egressGatewayId: null },
      { id: scratch, egressGatewayId: null },
      { id: signal, egressGatewayId: 'gateway-nl' },
    ]);
    expect(
      await query(
        staged,
        `SELECT id, applied, appliedAt IS NOT NULL AS stamped
         FROM automation_run_egress_restores ORDER BY id`,
      ),
    ).toEqual([
      { id: 'restore-banking', applied: 1, stamped: 1 },
      { id: 'restore-done', applied: 1, stamped: 0 },
      { id: 'restore-scratch-first', applied: 1, stamped: 1 },
      { id: 'restore-scratch-second', applied: 1, stamped: 1 },
      { id: 'restore-signal', applied: 1, stamped: 1 },
    ]);
    expect(summary.egressRoutes).toEqual([
      {
        id: signal,
        name: 'Signal',
        gatewayName: 'Netherlands',
        containerName: 'vpn-1',
      },
    ]);
  });

  it('keeps a device routed when the gateway it had before the run no longer exists', async () => {
    const staged = await stage('v0.7.0');
    await addGateway(staged, {
      id: 'gateway-us',
      name: 'United States',
      slot: 2,
    });
    await query(
      staged,
      `UPDATE android_devices SET egressGatewayId = 'gateway-us' WHERE id = '${signal}'`,
    );
    await addEgressRestore(staged, {
      id: 'restore-deleted-gateway',
      runId: 'run-running',
      deviceId: signal,
      previousGatewayId: 'gateway-deleted',
      createdAt: '2026-01-01 10:00:00',
    });
    await addEgressRestore(staged, {
      id: 'restore-deleted-device',
      runId: 'run-running',
      deviceId: 'device-deleted',
      previousGatewayId: null,
      createdAt: '2026-01-01 10:00:01',
    });

    await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      uploadsDir: '/app/uploads',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        `SELECT egressGatewayId FROM android_devices WHERE id = '${signal}'`,
      ),
    ).toEqual([{ egressGatewayId: 'gateway-us' }]);
    expect(
      await query(
        staged,
        'SELECT id, applied FROM automation_run_egress_restores ORDER BY id',
      ),
    ).toEqual([
      { id: 'restore-deleted-device', applied: 1 },
      { id: 'restore-deleted-gateway', applied: 1 },
    ]);
  });

  it('prepares every committed release fixture', async () => {
    const fixtures = await releaseFixtures();
    expect(fixtures.map(({ label }) => label)).toContain('v0.7.0');

    for (const { label } of fixtures) {
      const staged = await stage(label);
      const eventsBefore = await query(
        staged,
        'SELECT id, runId, sequence FROM automation_run_events ORDER BY runId, sequence',
      );

      const summary = await prepareStagedOrchestratorDatabase(staged, {
        resourcePrefix: 'restored',
        uploadsDir: '/app/uploads',
        imageExists: () => false,
      });

      expect(
        await query(staged, 'SELECT name FROM migrations ORDER BY id'),
      ).toEqual(knownOrchestratorMigrationNames().map((name) => ({ name })));
      expect(summary.devices.every(({ imageMissing }) => imageMissing)).toBe(
        true,
      );
      expect(
        await query(
          staged,
          `SELECT id FROM android_devices
           WHERE status != 'stopped' OR lifecycleStage != 'stopped' OR containerId IS NOT NULL
              OR containerName NOT LIKE 'restored-runtime-%'
              OR networkName NOT LIKE 'restored-net-%'
              OR volumeName NOT LIKE 'restored-data-%'
              OR json_extract(failure, '$.code') != 'runtime_image_missing'`,
        ),
      ).toEqual([]);
      expect(
        await query(staged, 'SELECT id FROM android_device_lifecycle_jobs'),
      ).toEqual([]);
      expect(
        await query(
          staged,
          "SELECT id FROM automation_runs WHERE status IN ('queued', 'running')",
        ),
      ).toEqual([]);
      const eventsAfter = await query(
        staged,
        'SELECT id, runId, sequence FROM automation_run_events ORDER BY runId, sequence',
      );
      expect(eventsAfter).toEqual(expect.arrayContaining(eventsBefore));
      expect(eventsAfter).toHaveLength(
        eventsBefore.length + summary.interruptedRuns,
      );
      expect(
        await query(
          staged,
          `SELECT run.id FROM automation_runs run
           WHERE run.lastEventSequence !=
             (SELECT COALESCE(MAX(sequence), 0) FROM automation_run_events WHERE runId = run.id)`,
        ),
      ).toEqual([]);
      expect(
        await query(
          staged,
          `SELECT id FROM external_android_devices
           WHERE attemptId IS NOT NULL
              OR json_extract(connection, '$.state') != 'disconnected'
              OR json_extract(connection, '$.failure') != 'verification_required'`,
        ),
      ).toEqual([]);
      expect(summary.externalDevices).toHaveLength(
        (await query(staged, 'SELECT id FROM external_android_devices')).length,
      );
      expect(
        await query(
          staged,
          `SELECT id FROM android_devices WHERE networkIp IS NOT NULL
           UNION ALL SELECT id FROM egress_gateways WHERE lastContainerId IS NOT NULL
           UNION ALL SELECT id FROM automation_run_egress_restores WHERE applied = 0`,
        ),
      ).toEqual([]);
    }
  });

  it('refuses a staged database that does not exist', async () => {
    await expect(
      prepareStagedOrchestratorDatabase(join(directory, 'missing.sqlite'), {
        resourcePrefix: 'rebroid',
        uploadsDir: '/app/uploads',
        imageExists: () => true,
      }),
    ).rejects.toThrow();
    expect(existsSync(join(directory, 'missing.sqlite'))).toBe(false);
  });
});
