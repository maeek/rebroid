/**
 * Writes `<release>/orchestrator.sqlite`: an orchestrator database from this checkout's schema with
 * representative rows. Run it at the commit you tag as a release, for example:
 *
 *   pnpm --filter rebroid-orchestrator fixture:generate v0.8.0
 *
 * Committed fixtures are never regenerated; the migration tests upgrade each one to the current schema.
 * Rows for tables an older schema lacks are skipped, so the seed only grows.
 *
 * Every value is a test value. Sealed values open with the keyring `fixtureKeyring` below.
 */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import type { SignInSecret } from '@rebroid/core/contracts/saved-sign-ins';
import { DataSource } from 'typeorm';
import { sealEnvironment } from '../../../src/container-workspaces/templates/template-environment';
import { orchestratorMigrations } from '../../../src/database/migrations';
import { setWorkflowKeyring } from '../../../src/database/workflow-keyring';
import { AgentAuthorityService } from '../../../src/host-agents/agent-authority.service';
import { HostAgentsRepository } from '../../../src/host-agents/persistence/host-agents.repository';
import { HostAgent } from '../../../src/host-agents/persistence/host-agent.entity';
import { HostPrivateKeys } from '../../../src/libvirt/hosts/host-private-keys';
import {
  type SignInConnection,
  signInEndpointOf,
} from '../../../src/saved-sign-ins/contracts/saved-sign-ins.port';
import { sealSignInSecret } from '../../../src/saved-sign-ins/sign-in-secret';
import type { ActivityReport } from '../../../src/virtual-machines/activity/activity-rules';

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

const sha256 = (value: string) => createHash('sha256').update(value);
const fixtureKeyring = sha256('rebroid-release-fixture-keyring').digest('hex');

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
const gateway = {
  office: '2f6d1b3c-8a4e-4b57-9c10-5d6e7f8a9b01',
  home: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c02',
};
const machine = '6f0c1f0e-6f5e-4a52-9d7a-0c1f6e1b2a3d';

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

const hasColumn = async (db: DataSource, table: string, column: string) =>
  (
    (await db.query('SELECT 1 FROM pragma_table_info(?) WHERE name = ?', [
      table,
      column,
    ])) as unknown[]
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
    targetDeviceId: machine,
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
    // Since v1.1.0 each size names its host.
    const host: Row = (await hasColumn(db, 'docker_volume_sizes', 'hostId'))
      ? { hostId: 'local' }
      : {};
    for (const [volumeName, sizeBytes] of volumes) {
      await insert(db, 'docker_volume_sizes', {
        ...host,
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
  if (await hasTable(db, 'libvirt_hosts')) await seedV100(db);
};

/** What v0.8.0 added: egress gateways, backup jobs, draft and single-step runs, and saved build steps. */
const seedV080 = async ({
  db,
  workflow,
}: {
  db: DataSource;
  workflow: string;
}) => {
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

/**
 * What v1.0.0 added: libvirt hosts and their agents, virtual machines, container workspaces, remote desktops,
 * saved sign-ins, and workflows on virtual machines and containers.
 */
const seedV100 = async (db: DataSource) => {
  const host = {
    local: 'local',
    rack: 'b1f0a7c2-3d4e-4f5a-8b6c-7d8e9f0a1b03',
    attic: 'c2a1b8d3-4e5f-4a6b-9c7d-8e9f0a1b2c04',
    cellar: 'd3b2c9e4-5f6a-4b7c-8d8e-9f0a1b2c3d05',
  };
  await seedHosts(db, host);
  await seedVirtualMachines(db, host);
  await seedContainerWorkspaces(db);
  await seedRemoteDesktops(db);

  await insert(db, 'automations', {
    id: 'workflow-restart-container',
    ownerUserId: owner,
    name: 'Restart container',
    definitionJson: JSON.stringify({
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Restart container' },
      spec: {
        inputs: [{ key: 'machine', type: 'container', required: true }],
        steps: [{ id: 'restart', uses: 'machine.restart', with: {} }],
      },
    }),
    createdAt: at(5),
    updatedAt: at(5),
  });
  await insert(db, 'workflow_webhooks', {
    id: 'webhook-restart',
    ownerUserId: owner,
    name: 'Restart hook',
    digest: '8'.repeat(64),
  });
  await insert(db, 'workflow_webhook_listeners', {
    id: 'webhook-listener-machine',
    endpointId: 'webhook-restart',
    workflowId: 'workflow-restart-machine',
    targetKind: 'virtual-machine',
    targetHostId: host.local,
    targetDeviceId: machine,
    definitionHash: '9'.repeat(64),
    configJson: '{}',
    inputSecretsJson: '{}',
  });

  const runs: Row[] = [
    {
      id: 'run-virtual-machine',
      automationId: 'workflow-restart-machine',
      automationTriggerId: 'trigger-restart-machine',
      targetKind: 'virtual-machine',
      targetHostId: host.local,
      targetDeviceId: machine,
      trigger: 'schedule',
    },
    {
      id: 'run-container',
      automationId: 'workflow-restart-container',
      targetKind: 'container',
      targetHostId: containerEngineHostId,
      targetDeviceId: 'web',
      trigger: 'manual',
    },
  ];
  for (const run of runs) {
    await insert(db, 'automation_runs', {
      ownerUserId: owner,
      status: 'success',
      startedAt: at(23),
      completedAt: at(24),
      createdAt: at(23),
      updatedAt: at(24),
      ...run,
    });
  }
};

const seedHosts = async (
  db: DataSource,
  host: { local: string; rack: string; attic: string; cellar: string },
) => {
  const keys = new HostPrivateKeys();
  const current = keys.generate(host.cellar);
  const pending = keys.generate(host.cellar);
  const hosts: Row[] = [
    { id: host.local, kind: 'local', name: 'This server' },
    { id: host.rack, kind: 'agent', name: 'Rack server' },
    { id: host.attic, kind: 'agent', name: 'Attic server', enabled: 0 },
    // Its key is being replaced.
    {
      id: host.cellar,
      kind: 'ssh',
      name: 'Cellar server',
      address: '192.168.1.20',
      port: 22,
      username: 'rebroid',
      pinnedFingerprint: `SHA256:${sha256('fixture-host-key').digest('base64').replace(/=+$/, '')}`,
      publicKey: current.publicKey,
      sealedPrivateKey: current.sealed,
      pendingPublicKey: pending.publicKey,
      pendingSealedPrivateKey: pending.sealed,
      keyAuthorized: 1,
    },
  ];
  for (const row of hosts) {
    await insert(db, 'libvirt_hosts', {
      createdAt: at(1),
      updatedAt: at(2),
      ...row,
    });
  }

  const authority = await new AgentAuthorityService(
    new HostAgentsRepository(db.getRepository(HostAgent)),
  ).make();
  await insert(db, 'agent_authority', {
    id: 1,
    ...authority.sealed,
    createdAt: at(1),
  });
  await insert(db, 'host_agents', {
    hostId: host.rack,
    keyHash: sha256('fixture-agent-key').digest('base64url'),
    services: JSON.stringify(['libvirt', 'engine']),
  });
  // Given a token that no agent has used.
  await insert(db, 'host_agents', {
    hostId: host.attic,
    enrolmentTokenHash: sha256('fixture-enrolment-token').digest('base64url'),
    enrolmentExpiresAt: at(59),
  });
};

const seedVirtualMachines = async (
  db: DataSource,
  host: { local: string; rack: string },
) => {
  const template = {
    ubuntu: 'e4c3daf5-6a7b-4c8d-9e9f-0a1b2c3d4e06',
    windows: 'f5d4eba6-7b8c-4d9e-8faa-1b2c3d4e5f07',
  };
  const pool = '0a5e6f7b-8c9d-4eaf-9b0c-2d3e4f5a6b08';
  const hardware = {
    firmware: 'uefi',
    vcpus: 2,
    memoryMib: 4096,
    tpm: false,
    cpuMode: 'host-passthrough',
    diskBus: 'virtio',
    nicModel: 'virtio',
    video: 'virtio',
    sound: false,
    guestAgent: true,
    clock: 'utc',
    hyperv: false,
    cdrom: null,
    autostart: false,
  };
  await insert(db, 'virtual_machine_templates', {
    id: template.ubuntu,
    name: 'Ubuntu server',
    description: 'A copy of the prepared image.',
    hostId: host.local,
    recipe: JSON.stringify({
      ...hardware,
      osPreset: 'ubuntu',
      disk: {
        kind: 'clone',
        poolUuid: pool,
        from: { poolUuid: pool, volume: 'ubuntu-base.qcow2' },
        mode: 'linked',
        sizeBytes: 26_843_545_600,
      },
      network: { kind: 'network', name: 'default', mac: null, fixedIp: null },
    }),
    maxPerUser: 2,
    createdAt: at(3),
    updatedAt: at(4),
  });
  await insert(db, 'virtual_machine_templates', {
    id: template.windows,
    name: 'Windows desktop',
    hostId: host.rack,
    recipe: JSON.stringify({
      ...hardware,
      osPreset: 'windows-11',
      firmware: 'uefi-secure',
      tpm: true,
      diskBus: 'sata',
      nicModel: 'e1000e',
      clock: 'localtime',
      hyperv: true,
      disk: {
        kind: 'new',
        poolUuid: pool,
        sizeBytes: 68_719_476_736,
        format: 'qcow2',
      },
      cdrom: { poolUuid: pool, volume: 'windows-11.iso' },
      network: { kind: 'bridge', name: 'br0', mac: null, fixedIp: null },
    }),
    enabled: 0,
    createdAt: at(3),
    updatedAt: at(3),
  });

  await insert(db, 'virtual_machine_metadata', {
    hostId: host.local,
    uuid: machine,
    ownerUserId: owner,
    tags: JSON.stringify(['build', 'nightly']),
    note: 'Runs the nightly builds.',
    keyboardLayout: 'de',
    displayName: 'Build server',
    icon: 'ubuntu',
    color: 'teal',
    rdpCertificate: sha256('fixture-rdp-certificate').digest('hex'),
    rdpAddress: '192.168.122.10',
    connections: JSON.stringify([
      {
        id: linkedShell.id,
        name: 'Shell',
        protocol: linkedShell.protocol,
        host: linkedShell.host,
        port: linkedShell.port,
        username: 'builder',
        options: linkedShell.options,
        identity: `SHA256:${sha256('fixture-guest-key').digest('base64').replace(/=+$/, '')}`,
        createdAt: '2026-12-01T10:06:00.000Z',
      },
      // Saved before a connection had a user name and options.
      {
        id: '1b6f7a8c-9d0e-4fba-8c1d-3e4f5a6b7c09',
        name: 'Screen',
        protocol: 'vnc',
        host: '192.168.122.10',
        port: 5900,
        identity: null,
        createdAt: '2026-12-01T10:05:00.000Z',
      },
    ]),
    templateId: template.ubuntu,
    createdAt: at(5),
    updatedAt: at(6),
    lastSeenAt: at(30),
    checkedAt: at(30),
  });
  // Nobody owns it, and its host has not shown it for ten minutes.
  await insert(db, 'virtual_machine_metadata', {
    hostId: host.rack,
    uuid: '2c7a8b9d-0e1f-4acb-9d2e-4f5a6b7c8d10',
    tags: '[]',
    note: '',
    createdAt: at(5),
    updatedAt: at(5),
    lastSeenAt: at(20),
    unseenMs: 600_000,
    checkedAt: at(30),
  });
  await insert(db, 'virtual_machine_metadata', {
    hostId: 'removed-host',
    uuid: '3d8b9cae-1f2a-4bdc-8e3f-5a6b7c8d9e11',
    ownerUserId: otherOwner,
    tags: '[]',
    note: '',
    createdAt: at(5),
    updatedAt: at(5),
    lastSeenAt: at(10),
    checkedAt: at(10),
    hostRemovedAt: at(11),
  });

  await insert(db, 'virtual_machine_claims', {
    hostId: host.local,
    uuid: machine,
    origin: 'rebroid',
    claimedAt: at(7),
  });
  await insert(db, 'virtual_machine_claims', {
    hostId: host.rack,
    uuid: '2c7a8b9d-0e1f-4acb-9d2e-4f5a6b7c8d10',
    origin: 'observed',
    claimedAt: at(8),
  });

  const report: ActivityReport = {
    reportId: '4e9cadbf-2a3b-4ced-9f4a-6b7c8d9e0f12',
    occurredAt: '2026-12-01T10:07:00.000Z',
    action: 'start',
    actor: { kind: 'user', userId: owner },
    outcome: 'success',
    machine: {
      hostId: host.local,
      hostName: 'This server',
      uuid: machine,
      name: 'build-server',
      displayName: 'Build server',
      icon: 'ubuntu',
    },
  };
  await insert(db, 'virtual_machine_activity_outbox', {
    occurredAt: report.occurredAt,
    payload: JSON.stringify(report),
  });
};

const seedContainerWorkspaces = async (db: DataSource) => {
  const template = {
    browser: '5fadbec0-3b4c-4dfe-8a5b-7c8d9e0f1a13',
    desktop: '6abecfd1-4c5d-4eaf-9b6c-8d9e0f1a2b14',
    editor: '7bcfdae2-5d6e-4fba-8c7d-9e0f1a2b3c15',
  };
  const registry = '8cd0ebf3a4b5';
  await insert(db, 'container_workspace_registries', {
    id: registry,
    url: 'https://registry.example.com/rebroid.json',
    file: JSON.stringify({
      version: 1,
      name: 'Example images',
      images: [
        {
          id: 'editor',
          name: 'Editor',
          description: 'A text editor.',
          category: 'development',
          image: 'registry.example.com/editor:1.0',
          downloadMb: 800,
          memoryMb: 2048,
          cpus: 1,
        },
      ],
    }),
    refreshedAt: at(5),
    createdAt: at(4),
  });

  const settings = {
    memoryMb: 2048,
    cpus: 1.5,
    idleMinutes: 60,
    clipboard: true,
    uploads: true,
    downloads: false,
    network: { internet: true, localNetworks: [], allLocalNetworks: false },
    appArguments: '',
    command: [],
  };
  const templates: Row[] = [
    {
      id: template.browser,
      name: 'Research browser',
      color: 'blue',
      description: 'Goes out through the office VPN.',
      enabled: 1,
      imageId: 'firefox',
      home: 'kept',
      containersPerUser: 2,
      audience: 'everyone',
      egressGatewayId: gateway.office,
      settings: JSON.stringify({
        ...settings,
        appArguments: '--kiosk https://example.com',
      }),
      sealedEnvironment: sealEnvironment(template.browser, [
        { name: 'EXAMPLE_TOKEN', value: 'fixture-value' },
      ]),
    },
    {
      id: template.desktop,
      name: 'Team desktop',
      description: '',
      enabled: 1,
      imageReference: 'registry.example.com/desktop:1.0',
      home: 'temporary',
      containersPerUser: 1,
      audience: 'groups',
      groupIds: JSON.stringify(['qa-team']),
      settings: JSON.stringify({
        ...settings,
        idleMinutes: null,
        network: { ...settings.network, localNetworks: ['192.168.1.0/24'] },
      }),
    },
    {
      id: template.editor,
      name: 'Editor',
      description: '',
      enabled: 0,
      imageId: `${registry}:editor`,
      home: 'kept',
      containersPerUser: 1,
      audience: 'everyone',
      settings: JSON.stringify(settings),
    },
  ];
  for (const row of templates) {
    await insert(db, 'container_workspace_templates', {
      groupIds: '[]',
      createdAt: at(5),
      updatedAt: at(6),
      ...row,
    });
  }

  const running = '9de1fca4-6e7f-4acb-9d8e-0f1a2b3c4d16';
  const stopped = 'aef20db5-7f8a-4bdc-8e9f-1a2b3c4d5e17';
  const workspaces: Row[] = [
    {
      id: running,
      ownerUserId: owner,
      name: 'Research browser',
      color: 'blue',
      templateId: template.browser,
      imageId: 'firefox',
      imageDigest: `sha256:${'6'.repeat(64)}`,
      desiredState: 'running',
      containerId: '7'.repeat(64),
      subnet: '10.213.0.0/28',
      address: '10.213.0.2',
      homeVolume: `rebroid-workspace-home-${running}`,
      keepHome: 1,
      idleMinutes: 60,
      ownIdleMinutes: 0,
      allowCidrs: '[]',
      egressGatewayId: gateway.office,
      lastViewedAt: at(29),
    },
    // Its template is gone since.
    {
      id: stopped,
      ownerUserId: otherOwner,
      name: 'Old desktop',
      templateId: 'bfa31ec6-8a9b-4ced-9faa-2b3c4d5e6f18',
      imageId: '',
      imageReference: 'registry.example.com/desktop:0.9',
      imageDigest: '',
      desiredState: 'stopped',
      subnet: '10.213.0.16/28',
      address: '10.213.0.18',
      homeVolume: `rebroid-workspace-temp-${stopped}`,
      keepHome: 0,
      allowCidrs: JSON.stringify(['192.168.1.0/24']),
    },
  ];
  for (const row of workspaces) {
    await insert(db, 'container_workspaces', {
      selkiesVersion: '2.3.1',
      networkName: `rebroid-workspace-${row.id}`,
      memoryMb: 2048,
      cpus: 1.5,
      clipboard: 1,
      uploads: 1,
      downloads: 0,
      allowInternet: 1,
      createdAt: at(8),
      updatedAt: at(9),
      ...row,
    });
  }
};

/** A remote desktop that is linked to `machine`. */
const linkedShell: SignInConnection = {
  id: 'c0b42fd7-9bac-4dfe-8abb-3c4d5e6f7a19',
  protocol: 'ssh',
  hostId: 'local',
  host: null,
  port: 22,
  options: { command: 'tmux new -A -s main' },
};

const seedRemoteDesktops = async (db: DataSource) => {
  const office: SignInConnection = {
    id: 'd1c53ae8-acbd-4eaf-9bcc-4d5e6f7a8b20',
    protocol: 'rdp',
    hostId: 'local',
    host: 'office-pc.example.com',
    port: 3389,
    options: { keyboardLayout: 'de', effects: 'full' },
  };
  const desktops: Row[] = [
    {
      id: office.id,
      name: 'Office PC',
      color: 'violet',
      protocol: office.protocol,
      host: office.host,
      port: office.port,
      username: 'fixture',
      options: JSON.stringify(office.options),
      identity: sha256('fixture-office-certificate').digest('hex'),
      lastOpenedAt: at(20),
    },
    // Never opened.
    {
      id: 'e2d64bf9-bdce-4fba-8cdd-5e6f7a8b9c21',
      name: 'Media box',
      protocol: 'vnc',
      host: '192.168.1.30',
      port: 5900,
      options: JSON.stringify({ viewOnly: true }),
    },
  ];
  for (const row of desktops) {
    await insert(db, 'remote_desktops', {
      ownerUserId: owner,
      createdAt: at(6),
      updatedAt: at(7),
      ...row,
    });
  }

  const signIn = {
    office: 'f3e75c0a-cedf-4acb-9dee-6f7a8b9c0d22',
    builder: 'a4f86d1b-dfe0-4bdc-8eff-7a8b9c0d1e23',
    guest: 'b5a97e2c-e0f1-4ced-9f0a-8b9c0d1e2f24',
  };
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const signIns: Array<[string, string, string, string, SignInSecret]> = [
    [
      signIn.office,
      'Office',
      'fixture',
      'EXAMPLE',
      { type: 'password', password: 'fixture-password' },
    ],
    [
      signIn.builder,
      'Build key',
      'builder',
      '',
      { type: 'key', privateKey, passphrase: '' },
    ],
    [signIn.guest, 'Guest', 'guest', '', { type: 'none' }],
  ];
  for (const [id, name, username, domain, secret] of signIns) {
    await insert(db, 'saved_sign_ins', {
      id,
      ownerUserId: owner,
      name,
      username,
      domain,
      secretType: secret.type,
      sealedSecret: sealSignInSecret(id, secret),
      createdAt: at(6),
      updatedAt: at(6),
    });
  }
  const uses: Array<[SignInConnection, string]> = [
    [office, signIn.office],
    [linkedShell, signIn.builder],
  ];
  for (const [connection, signInId] of uses) {
    await insert(db, 'saved_sign_in_uses', {
      userId: owner,
      connectionId: connection.id,
      endpoint: signInEndpointOf(connection),
      signInId,
    });
  }
};

const main = async () => {
  mkdirSync(join(__dirname, label), { recursive: true });
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: output,
    entities: [HostAgent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  try {
    setWorkflowKeyring(fixtureKeyring);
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
