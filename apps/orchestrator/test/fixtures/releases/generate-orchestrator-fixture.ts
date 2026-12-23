/**
 * Writes `<release>/orchestrator.sqlite`: an orchestrator database from this checkout's schema with
 * representative rows. Run it at the commit you tag as a release, for example:
 *
 *   pnpm --filter rebroid-orchestrator fixture:generate v0.8.0
 *
 * Committed fixtures are never regenerated; the migration tests upgrade each one to the current schema.
 * Rows for tables an older schema lacks are skipped, so the seed only grows.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../../src/database/migrations';

const label = process.argv[2];
if (!label || !/^v\d+\.\d+\.\d+$/.test(label)) {
  process.stderr.write(
    'Usage: pnpm --filter rebroid-orchestrator fixture:generate <release label, for example v0.8.0>\n',
  );
  process.exit(1);
}
const output = join(__dirname, label, 'orchestrator.sqlite');
if (existsSync(output)) {
  process.stderr.write(
    `${output} already exists. Committed fixtures are never regenerated.\n`,
  );
  process.exit(1);
}

const owner = 'fixture-owner';
const otherOwner = 'fixture-other-owner';
const at = (minute: number) =>
  `2026-12-01 10:${String(minute).padStart(2, '0')}:00.000`;

const signal = {
  id: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01',
  shortId: '6b3f0d2a4c1e',
};
const banking = {
  id: '9e7c4a10-2b8d-4d3e-8f60-1a2b3c4d5e02',
  shortId: '9e7c4a102b8d',
};
const scratch = {
  id: 'c41d5e6f-7a8b-4c9d-a0e1-f2a3b4c5d603',
  shortId: 'c41d5e6f7a8b',
};
const external = 'external-pixel-8';
const attachment = 'attachment-fixture-1';
const apk = {
  owned: 'apk-owned-signal',
  shared: 'apk-shared-browser',
};
const image = 'rebroid/redroid:14.0.0-gapps';

type Row = Record<string, string | number | null>;

const insert = async (db: DataSource, table: string, row: Row) => {
  const columns = Object.keys(row);
  await db.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns
      .map(() => '?')
      .join(', ')})`,
    Object.values(row),
  );
};

const hasTable = async (db: DataSource, table: string) =>
  (
    (await db.query(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
      [table],
    )) as unknown[]
  ).length > 0;

const managedDevice = (
  device: { id: string; shortId: string },
  row: Row,
): Row => ({
  id: device.id,
  ownerUserId: owner,
  containerImage: image,
  runtimeKind: 'redroid',
  containerName: `rebroid-runtime-${device.shortId}`,
  networkName: `rebroid-net-${device.shortId}`,
  createdAt: at(0),
  updatedAt: at(30),
  ...row,
});

const seed = async (db: DataSource) => {
  await insert(db, 'uploaded_apks', {
    id: apk.owned,
    ownerUserId: owner,
    isShared: 0,
    originalName: 'Signal.apk',
    sha256: 'a'.repeat(64),
    sizeBytes: 104_857_600,
    filePath: `/app/uploads/${'a'.repeat(64)}.apk`,
    displayName: 'Signal',
    packageName: 'org.thoughtcrime.securesms',
    googlePlayServicesVerdict: 'likely',
    googlePlayServicesEvidenceJson: JSON.stringify([
      'dex_google_play_services',
    ]),
    createdAt: at(1),
    updatedAt: at(1),
  });
  await insert(db, 'uploaded_apks', {
    id: apk.shared,
    ownerUserId: otherOwner,
    isShared: 1,
    originalName: 'Browser.apk',
    sha256: 'b'.repeat(64),
    sizeBytes: 52_428_800,
    filePath: `/app/uploads/${'b'.repeat(64)}.apk`,
    displayName: 'Browser',
    packageName: 'org.mozilla.fennec_fdroid',
    createdAt: at(2),
    updatedAt: at(2),
  });
  await insert(db, 'apk_block_rules', {
    scope: 'sha256',
    value: 'c'.repeat(64),
    reason: 'Blocked by an administrator.',
    originalName: 'Blocked.apk',
    packageName: 'com.example.blocked',
  });

  // Running, persistent, with several saved profiles. "Work" and "work" share one volume.
  await insert(
    db,
    'android_devices',
    managedDevice(signal, {
      name: 'Signal',
      status: 'running',
      lifecycleStage: 'ready',
      containerId: 'd'.repeat(64),
      volumeName: `rebroid-data-${signal.shortId}-default`,
      profileMode: 'persistent',
      profileName: 'default',
      savedProfilesJson: JSON.stringify([
        { mode: 'persistent', name: 'default' },
        { mode: 'persistent', name: 'Work' },
        { mode: 'persistent', name: 'work' },
        { mode: 'persistent', name: 'Travel' },
      ]),
      memoryLimitMb: 4096,
      cpuLimitCpus: 2,
      networkPolicyAllowCidrs: JSON.stringify(['10.20.0.0/16']),
      networkPolicyAllowInternet: 1,
      networkPolicyRevision: 3,
      networkPolicyStatus: 'applied',
      networkPolicyMessage: 'Policy applied to DOCKER-USER.',
      networkPolicyAppliedAt: at(10),
      apkFilePath: `/app/uploads/${'a'.repeat(64)}.apk`,
      apkOriginalName: 'Signal.apk',
      apkPackageName: 'org.thoughtcrime.securesms',
      uploadedApkId: apk.owned,
      lastScrcpyActivityAt: at(29),
      lastStartedAt: at(10),
      provisioningStartedAt: at(3),
      provisioningCompletedAt: at(9),
    }),
  );
  // Stopped after a failed start.
  await insert(
    db,
    'android_devices',
    managedDevice(banking, {
      name: 'Banking',
      status: 'stopped',
      lifecycleStage: 'stopped',
      statusMessage: 'The runtime stopped unexpectedly.',
      containerId: 'e'.repeat(64),
      volumeName: `rebroid-data-${banking.shortId}-default`,
      profileMode: 'persistent',
      profileName: 'default',
      savedProfilesJson: JSON.stringify([
        { mode: 'persistent', name: 'default' },
      ]),
      recreateContainerOnNextStart: 1,
      lastStartedAt: at(11),
      lastStoppedAt: at(12),
      failure: JSON.stringify({
        code: 'container_exited',
        operation: 'start',
        stage: 'container_starting',
        retryable: true,
        technical: 'exit status 137',
        exitCode: 137,
        occurredAt: '2026-12-01T10:12:00.000Z',
        cause: null,
      }),
    }),
  );
  // Stopped on a temporary profile, which is discarded on the next start.
  await insert(
    db,
    'android_devices',
    managedDevice(scratch, {
      name: 'Scratch',
      ownerUserId: otherOwner,
      status: 'stopped',
      lifecycleStage: 'stopped',
      volumeName: `rebroid-data-${scratch.shortId}-temporary`,
      profileMode: 'temporary',
      profileName: null,
      savedProfilesJson: JSON.stringify([
        { mode: 'temporary', name: 'temporary' },
      ]),
      removeDataOnRemoval: 1,
      networkPolicyEnabled: 0,
      scrcpyTransport: 'websocket',
      inactivityTimeoutSeconds: 300,
      lastStoppedAt: at(13),
    }),
  );

  await insert(db, 'external_android_devices', {
    id: external,
    ownerUserId: owner,
    name: 'Pixel 8',
    transport: 'tcp',
    selector: '192.168.1.40:5555',
    attemptId: 'attempt-fixture-1',
    connection: JSON.stringify({
      displaySize: { width: 1080, height: 2400 },
      profile: {
        manufacturer: 'Google',
        model: 'Pixel 8',
        androidRelease: '16',
        sdk: '36',
      },
      virtualDisplays: true,
      state: 'ready',
      failure: null,
      attemptId: 'attempt-fixture-1',
      attachmentId: attachment,
      observedAt: '2026-12-01T10:20:00.000Z',
    }),
    lastActivityAt: at(20),
    maxSessionSeconds: 3600,
    trustDigest: 'f'.repeat(64),
    trustedAt: at(15),
    trustExpiresAt: '2026-12-31 10:15:00.000',
    unattendedConnect: 1,
    createdAt: at(14),
  });

  await insert(db, 'android_device_lifecycle_jobs', {
    id: 'lifecycle-start-banking',
    deviceId: banking.id,
    kind: 'start',
    status: 'pending',
    attempts: 1,
    payloadJson: JSON.stringify({
      profileMode: 'persistent',
      profileName: 'default',
    }),
    lastError: 'exit status 137',
    createdAt: at(12),
    updatedAt: at(12),
  });
  await insert(db, 'android_device_lifecycle_jobs', {
    id: 'lifecycle-install-signal',
    deviceId: signal.id,
    kind: 'install_apk',
    status: 'running',
    payloadJson: JSON.stringify({ uploadedApkId: apk.owned }),
    createdAt: at(25),
    updatedAt: at(26),
  });

  await insert(db, 'scheduled_tasks', {
    id: 'scheduled-clean-orphaned-apks',
    name: 'Clean orphaned APK files',
    kind: 'predefined',
    predefinedKey: 'clean-orphaned-apk-files',
    cronExpression: '0 * * * *',
    actionType: 'clean_orphaned_apk_files',
    lastRunAt: at(0),
    nextRunAt: '2026-12-01 11:00:00.000',
    lastStatus: 'success',
    createdAt: at(0),
    updatedAt: at(0),
  });

  const workflow = 'workflow-open-settings';
  await insert(db, 'automations', {
    id: workflow,
    ownerUserId: owner,
    name: 'Open settings',
    description: 'Opens Android settings and checks the title.',
    definitionJson: JSON.stringify({
      apiVersion: 'rebroid.io/automation/v2',
      kind: 'AndroidAutomation',
      metadata: { name: 'Open settings', tags: ['fixture'] },
      spec: {
        steps: [
          {
            id: 'launch',
            uses: 'app.launch',
            with: { packageName: 'com.android.settings' },
          },
          {
            id: 'check',
            uses: 'assert.textExists',
            with: { text: 'Settings' },
          },
        ],
      },
    }),
    createdAt: at(4),
    updatedAt: at(4),
  });
  await insert(db, 'automations', {
    id: 'workflow-restart-machine',
    ownerUserId: owner,
    name: 'Restart machine',
    definitionJson: JSON.stringify({
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Restart machine' },
      spec: {
        inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
        steps: [
          { id: 'start', uses: 'machine.start', with: {} },
          { id: 'pause', uses: 'flow.wait', with: { durationMs: 5000 } },
        ],
      },
    }),
    createdAt: at(4),
    updatedAt: at(4),
  });
  await insert(db, 'automation_triggers', {
    id: 'trigger-nightly',
    ownerUserId: owner,
    name: 'Nightly',
    automationId: workflow,
    targetDeviceId: banking.id,
    profileMode: 'persistent',
    profileName: 'default',
    tagsJson: JSON.stringify(['nightly']),
    triggerType: 'schedule',
    triggerConfigJson: JSON.stringify({
      cronExpression: '0 2 * * *',
      startPolicy: 'start-if-needed',
    }),
    nextRunAt: '2026-12-02 02:00:00.000',
    createdAt: at(5),
    updatedAt: at(5),
  });
  await insert(db, 'automation_triggers', {
    id: 'trigger-restart-machine',
    ownerUserId: owner,
    name: 'Restart machine',
    automationId: 'workflow-restart-machine',
    targetKind: 'virtual-machine',
    targetHostId: 'local',
    targetDeviceId: '6f0c1f0e-6f5e-4a52-9d7a-0c1f6e1b2a3d',
    triggerType: 'schedule',
    triggerConfigJson: JSON.stringify({ cronExpression: '0 3 * * *' }),
    nextRunAt: '2026-12-02 03:00:00.000',
    createdAt: at(5),
    updatedAt: at(5),
  });

  const runs: Row[] = [
    {
      id: 'run-completed',
      automationTriggerId: 'trigger-nightly',
      targetDeviceId: banking.id,
      targetProfileMode: 'persistent',
      targetProfileName: 'default',
      trigger: 'schedule',
      status: 'success',
      startedAt: at(6),
      completedAt: at(7),
      lastEventSequence: 3,
      createdAt: at(6),
      updatedAt: at(7),
    },
    {
      id: 'run-running',
      targetDeviceId: signal.id,
      targetProfileMode: 'persistent',
      targetProfileName: 'default',
      trigger: 'manual',
      status: 'running',
      startedAt: at(27),
      lastEventSequence: 2,
      createdAt: at(27),
      updatedAt: at(28),
    },
    {
      id: 'run-queued',
      invocationKey: 'api-delivery-1',
      targetDeviceId: external,
      targetKind: 'external',
      targetAttachmentId: attachment,
      trigger: 'api',
      status: 'queued',
      createdAt: at(28),
      updatedAt: at(28),
    },
  ];
  for (const run of runs) {
    await insert(db, 'automation_runs', {
      automationId: workflow,
      ownerUserId: owner,
      ...run,
    });
  }

  const events: Array<[string, number, string, string | null, string]> = [
    ['run-completed', 1, 'run.started', null, 'Started'],
    ['run-completed', 2, 'step.completed', 'launch', 'Launched settings'],
    ['run-completed', 3, 'run.completed', null, 'Completed'],
    ['run-running', 1, 'run.started', null, 'Started'],
    ['run-running', 2, 'step.completed', 'launch', 'Launched settings'],
  ];
  for (const [runId, sequence, type, stepId, message] of events) {
    await insert(db, 'automation_run_events', {
      id: `${runId}-event-${sequence}`,
      runId,
      ownerUserId: owner,
      sequence,
      type,
      stepId,
      message,
      dataJson: JSON.stringify(stepId ? { stepId } : {}),
      createdAt: at(6 + sequence),
    });
  }
  const results: Array<[string, number, string]> = [
    ['run-completed', 1, 'launch'],
    ['run-completed', 2, 'check'],
    ['run-running', 1, 'launch'],
  ];
  for (const [runId, sequence, stepId] of results) {
    await insert(db, 'automation_run_step_results', {
      runId,
      sequence,
      resultJson: JSON.stringify({ stepId, status: 'success', outputs: {} }),
    });
  }

  await insert(db, 'api_run_receipts', {
    owner,
    tokenId: 'api-token-fixture',
    deliveryKey: 'api-delivery-1',
    requestDigest: '2'.repeat(64),
    runId: 'run-queued',
    expiresAt: 1_796_212_800_000,
  });
  await insert(db, 'workflow_webhooks', {
    id: 'webhook-deploy',
    ownerUserId: owner,
    name: 'Deploy hook',
    digest: '3'.repeat(64),
    lastTriggeredAt: 1_764_583_200_000,
  });
  await insert(db, 'workflow_webhook_listeners', {
    id: 'webhook-listener-signal',
    endpointId: 'webhook-deploy',
    workflowId: workflow,
    targetDeviceId: signal.id,
    definitionHash: '4'.repeat(64),
    configJson: JSON.stringify({ profileMode: 'persistent' }),
    inputSecretsJson: '{}',
  });
  await insert(db, 'workflow_webhook_deliveries', {
    id: 'webhook-delivery-1',
    endpointId: 'webhook-deploy',
    ownerUserId: owner,
    requestId: 'request-fixture-1',
    createdAt: 1_764_583_200_000,
    requestKey: 'delivery-key-1',
    outcomesJson: JSON.stringify([{ listenerId: 'webhook-listener-signal' }]),
  });

  const volumes: Array<[string, number]> = [
    [`rebroid-data-${signal.shortId}-default`, 2_147_483_648],
    [`rebroid-data-${signal.shortId}-work`, 1_073_741_824],
    [`rebroid-data-${signal.shortId}-travel`, 536_870_912],
    [`rebroid-data-${banking.shortId}-default`, 3_221_225_472],
    [`rebroid-data-${scratch.shortId}-temporary`, 268_435_456],
  ];
  // Added in v0.8.0.
  if (await hasTable(db, 'docker_volume_sizes')) {
    for (const [volumeName, sizeBytes] of volumes) {
      await insert(db, 'docker_volume_sizes', {
        volumeName,
        sizeBytes,
        measuredAt: at(0),
      });
    }
  }

  await insert(db, 'container_image_runtime_metadata', {
    imageRef: image,
    imageId: `sha256:${'1'.repeat(64)}`,
    runtimeKind: 'redroid',
    androidVersion: '14',
    architecture: 'amd64',
    gmsMode: 'gapps',
    signatureSpoofing: 'external_required',
    createdAt: at(0),
    updatedAt: at(0),
  });
  await insert(db, 'container_image_build_recipes', {
    id: 'recipe-gapps-14',
    name: 'Android 14 with Google Play',
    targetImage: image,
    baseImage: 'redroid/redroid:14.0.0-latest',
    runtimeKind: 'redroid',
    androidVersion: '14',
    architecture: 'amd64',
    gmsMode: 'gapps',
    dockerfile: 'FROM redroid/redroid:14.0.0-latest\n',
    createdAt: at(0),
    updatedAt: at(0),
  });
  await insert(db, 'container_image_build_jobs', {
    id: 'build-gapps-14',
    recipeId: 'recipe-gapps-14',
    targetImage: image,
    baseImage: 'redroid/redroid:14.0.0-latest',
    status: 'succeeded',
    buildKind: 'redroid_gapps_patch',
    phase: 'complete',
    runtimeKind: 'redroid',
    androidVersion: '14',
    architecture: 'amd64',
    gmsMode: 'gapps',
    dockerfile: 'FROM redroid/redroid:14.0.0-latest\n',
    logTail: 'Build completed.',
    imageId: `sha256:${'1'.repeat(64)}`,
    startedAt: at(0),
    finishedAt: at(2),
    createdAt: at(0),
    updatedAt: at(2),
  });

  if (await hasTable(db, 'egress_gateways')) {
    await seedV080({ db, workflow });
  }
};

/** What v0.8.0 added: egress gateways, backup jobs, draft and single-step runs, and saved build steps. */
const seedV080 = async ({
  db,
  workflow,
}: {
  db: DataSource;
  workflow: string;
}) => {
  const gateway = {
    office: '2f6d1b3c-8a4e-4b57-9c10-5d6e7f8a9b01',
    home: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c02',
  };
  await insert(db, 'egress_gateways', {
    id: gateway.office,
    name: 'Office VPN',
    containerName: 'gluetun',
    lastContainerId: '5'.repeat(64),
    egressNetworkName: 'rebroid-egress-2f6d1b3c8a4e',
    gatewayIp: '172.30.0.2',
    routeTableSlot: 0,
    lastExitIp: '203.0.113.10',
    lastExitCountry: 'NL',
    lastTestedAt: at(8),
    keepAttached: 1,
    createdAt: at(3),
    updatedAt: at(8),
  });
  // Added, but its container was never seen.
  await insert(db, 'egress_gateways', {
    id: gateway.home,
    name: 'Home VPN',
    containerName: 'wireguard',
    egressNetworkName: 'rebroid-egress-7a8b9c0d1e2f',
    routeTableSlot: 1,
    createdAt: at(4),
    updatedAt: at(4),
  });
  // A running workflow switched Signal from the office to the home gateway and has yet to put it back.
  await db.query(
    'UPDATE android_devices SET egressGatewayId = ?, networkIp = ? WHERE id = ?',
    [gateway.home, '172.31.0.2', signal.id],
  );
  await db.query(
    'UPDATE android_devices SET egressGatewayId = ? WHERE id = ?',
    [gateway.office, banking.id],
  );
  await insert(db, 'automation_run_egress_restores', {
    id: 'egress-restore-running',
    runId: 'run-running',
    deviceId: signal.id,
    previousGatewayId: gateway.office,
    createdAt: at(27),
  });
  await insert(db, 'automation_run_egress_restores', {
    id: 'egress-restore-completed',
    runId: 'run-completed',
    deviceId: banking.id,
    previousGatewayId: gateway.office,
    applied: 1,
    createdAt: at(6),
    appliedAt: at(7),
  });

  const runs: Row[] = [
    { id: 'run-draft', automationId: workflow, draft: 1 },
    { id: 'run-single-step', automationId: 'ephemeral-step-fixture' },
  ];
  for (const run of runs) {
    await insert(db, 'automation_runs', {
      ownerUserId: owner,
      targetDeviceId: signal.id,
      targetProfileMode: 'persistent',
      targetProfileName: 'default',
      trigger: 'manual',
      status: 'success',
      startedAt: at(21),
      completedAt: at(22),
      createdAt: at(21),
      updatedAt: at(22),
      ...run,
    });
  }

  await db.query(
    'UPDATE container_image_build_jobs SET workflow = ? WHERE id = ?',
    [
      JSON.stringify({
        builderId: 'mind-the-gapps-v1',
        sourceName: 'MindTheGapps',
        sourceLink:
          'https://gitlab.com/MindTheGapps/vendor_gapps/-/tree/upsilon',
        steps: [
          { id: 'queued', label: 'Queued' },
          { id: 'pulling_base', label: 'Pull ReDroid base' },
          {
            id: 'building_gapps',
            label: 'Build MindTheGapps package',
            cacheable: true,
          },
          { id: 'building_image', label: 'Patch image' },
          { id: 'complete', label: 'Complete' },
        ],
      }),
      'build-gapps-14',
    ],
  );

  const options = {
    includeDeviceData: true,
    skipUserFiles: true,
    profiles: 'all',
    deviceIds: null,
    runningDevices: 'stop',
    includeApks: true,
    includeExternalAdbKey: false,
  };
  await insert(db, 'backup_jobs', {
    id: 'backup-completed',
    ownerUserId: owner,
    ownerLabel: 'Fixture owner',
    optionsJson: JSON.stringify(options),
    status: 'completed',
    phase: 'done',
    bytesWritten: 734_003_200,
    estimatedBytes: 1_073_741_824,
    fileName: 'rebroid-backup-20261201T101500Z.zip',
    stoppedDeviceIdsJson: JSON.stringify([signal.id]),
    createdAt: at(15),
    startedAt: at(15),
    completedAt: at(18),
    updatedAt: at(18),
  });
  await insert(db, 'backup_jobs', {
    id: 'backup-failed',
    ownerUserId: owner,
    ownerLabel: 'Fixture owner',
    optionsJson: JSON.stringify({ ...options, includeDeviceData: false }),
    status: 'failed',
    phase: 'databases',
    error: 'The backup could not be written.',
    createdAt: at(19),
    startedAt: at(19),
    completedAt: at(19),
    updatedAt: at(19),
  });
};

const main = async () => {
  mkdirSync(join(__dirname, label), { recursive: true });
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: output,
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  try {
    await seed(db);
    await db.query('VACUUM');
  } finally {
    await db.destroy();
  }
  console.log(`Wrote ${output}`);
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
