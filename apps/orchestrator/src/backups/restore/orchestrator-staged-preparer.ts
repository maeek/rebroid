import { workspaceResourceNames } from '@rebroid/core/container-workspaces/naming';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import { refuseNewerOrchestratorDatabase } from '../../database/schema-compatibility';
import { DataSource, type EntityManager } from 'typeorm';
import {
  parseSavedProfiles,
  runtimeResourceNames,
  selectApplicationProfile,
} from '../../android-apps/contracts/runtime-resource-naming';
import type { ApplicationFailureCode } from '../../android-apps/contracts/application-failure';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import { orchestratorMigrations } from '../../database/migrations';
import { BUILD_FILES_DIRECTORY } from '../../container-images/contracts/build-file-backup-source.port';
import { egressNetworkNameFor } from '../../docker/contracts/docker-egress-naming';

export interface PreparedOrchestratorSummary {
  appliedMigrations: string[];
  devices: Array<{
    id: string;
    name: string;
    ownerUserId: string | null;
    containerImage: string;
    volumes: Array<{ volumeName: string; profiles: string[] }>;
    imageMissing: boolean;
  }>;
  /** The containers with a desktop or an app. */
  workspaces: Array<{
    id: string;
    name: string;
    /** The volume with its saved files, or null when it keeps none. */
    homeVolume: string | null;
  }>;
  externalDevices: Array<{ id: string; name: string }>;
  /** How much else there is. */
  counts: {
    workflows: number;
    virtualMachineHosts: number;
    containerTemplates: number;
    remoteDesktops: number;
  };
  interruptedRuns: number;
  /**
   * Devices that keep routing through an egress gateway. They have no internet until the
   * gateway's container runs on this host.
   */
  egressRoutes: Array<{
    id: string;
    name: string;
    gatewayName: string;
    containerName: string;
  }>;
  /** Libvirt hosts whose agent is the one that was enrolled when the backup was made. */
  agentHosts: Array<{ id: string; name: string }>;
}

interface StagedPreparationOptions {
  /** The resource prefix this host names Docker resources with. */
  resourcePrefix: string;
  /** Where this host keeps uploaded files. */
  uploadsDir: string;
  imageExists: (ref: string) => boolean | Promise<boolean>;
}

interface StagedDeviceRow {
  id: string;
  name: string;
  ownerUserId: string | null;
  containerImage: string;
  profileMode: ApplicationProfileMode;
  profileName: string | null;
  savedProfilesJson: string | null;
}

/**
 * Persistent profiles grouped by the volume that serves them, under ID-based names with the
 * current prefix. The active persistent profile counts even when it was never recorded.
 */
const persistentVolumes = (
  device: StagedDeviceRow,
  volumeFor: (profile: string) => string,
) => {
  const names = parseSavedProfiles(device.savedProfilesJson)
    .filter(({ mode }) => mode === ApplicationProfileMode.Persistent)
    .map(({ name }) => name);
  if (device.profileMode === ApplicationProfileMode.Persistent) {
    const active = selectApplicationProfile(device).name;
    if (!names.includes(active)) names.unshift(active);
  }
  const volumes = new Map<string, string[]>();
  for (const name of names) {
    const volumeName = volumeFor(name);
    volumes.set(volumeName, [...(volumes.get(volumeName) ?? []), name]);
  }
  return [...volumes].map(([volumeName, profiles]) => ({
    volumeName,
    profiles,
  }));
};

const stoppedMessage =
  'Application is stopped. A new container will be created on next start.';
const imageMissingMessage =
  'Runtime image missing on this host. Rebuild it, then start the app.';

const imageMissingFailure = (image: string, occurredAt: string) => ({
  code: 'runtime_image_missing' satisfies ApplicationFailureCode,
  operation: 'start',
  stage: 'stopped',
  retryable: true,
  technical: `Image ${image} is not on this host after a restore.`,
  exitCode: null,
  occurredAt,
  cause: null,
});

/** Checks each distinct image once. */
const missingImages = async (
  devices: StagedDeviceRow[],
  imageExists: StagedPreparationOptions['imageExists'],
) => {
  const missing = new Set<string>();
  for (const image of new Set(devices.map((device) => device.containerImage))) {
    if (!(await imageExists(image))) missing.add(image);
  }
  return missing;
};

/** Every device is stopped with no container, so the first start reconciles Docker explicitly. */
const stopDevices = async (
  manager: EntityManager,
  devices: StagedDeviceRow[],
  missing: Set<string>,
  resourcePrefix: string,
) => {
  const occurredAt = new Date().toISOString();
  for (const device of devices) {
    const names = runtimeResourceNames({ id: device.id }, resourcePrefix);
    const imageMissing = missing.has(device.containerImage);
    await manager.query(
      `UPDATE android_devices
       SET status = 'stopped', lifecycleStage = 'stopped', containerId = NULL,
           appliedRendering = NULL, recreateContainerOnNextStart = 0, networkIp = NULL,
           statusMessage = ?, failure = ?,
           containerName = ?, networkName = ?, volumeName = ?
       WHERE id = ?`,
      [
        imageMissing ? imageMissingMessage : stoppedMessage,
        imageMissing
          ? JSON.stringify(
              imageMissingFailure(device.containerImage, occurredAt),
            )
          : null,
        names.containerName,
        names.networkName,
        names.volumeFor(selectApplicationProfile(device).name),
        device.id,
      ],
    );
  }
  await manager.query('DELETE FROM android_device_lifecycle_jobs');
};

const interruptedRunMessage =
  'Automation stopped because Rebroid was restored from a backup.';
const now = "strftime('%Y-%m-%d %H:%M:%f', 'now')";

/**
 * Fails queued and running runs the way a restart does, appending their `run.failed` event
 * after the last one, so run IDs and event order survive.
 */
const interruptActiveRuns = async (manager: EntityManager) => {
  const runs = (await manager.query(
    `UPDATE automation_runs
     SET status = 'failed', error = ?, completedAt = ${now}, updatedAt = ${now},
         lastEventSequence = lastEventSequence + 1
     WHERE status IN ('queued', 'running')
     RETURNING id, ownerUserId, lastEventSequence`,
    [interruptedRunMessage],
  )) as Array<{ id: string; ownerUserId: string; lastEventSequence: number }>;
  for (const run of runs) {
    await manager.query(
      `INSERT INTO automation_run_events (id, runId, ownerUserId, sequence, type, message, dataJson)
       VALUES (?, ?, ?, ?, 'run.failed', ?, '{}')`,
      [
        randomUUID(),
        run.id,
        run.ownerUserId,
        run.lastEventSequence,
        interruptedRunMessage,
      ],
    );
  }
  return runs.length;
};

const parseObject = (raw: string | null): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

/**
 * No attachment survives a restore: each external device is disconnected and must be verified
 * and attached again. Its observed display and profile are kept for the device list.
 */
const detachExternalDevices = async (manager: EntityManager) => {
  const devices = (await manager.query(
    'SELECT id, name, connection FROM external_android_devices ORDER BY name, id',
  )) as Array<{ id: string; name: string; connection: string | null }>;
  for (const device of devices) {
    const { displaySize, profile } = parseObject(device.connection);
    const connection = {
      ...(displaySize ? { displaySize } : {}),
      ...(profile ? { profile } : {}),
      attemptId: null,
      attachmentId: null,
      state: 'disconnected',
      failure: 'verification_required',
      observedAt: null,
    };
    await manager.query(
      'UPDATE external_android_devices SET attemptId = NULL, connection = ? WHERE id = ?',
      [JSON.stringify(connection), device.id],
    );
  }
  return devices.map(({ id, name }) => ({ id, name }));
};

const interruptedBuildMessage = 'Build interrupted by a restore.';
const buildFailedLine = `Build failed: ${interruptedBuildMessage}`;
/** The build log keeps its tail, like the build job service. */
const buildLogTailMaxLength = 60_000;

/**
 * Devices keep their gateway so they never fall back to Direct. The gateway's container is found
 * again by name on this host; until then its devices have no internet. Its egress network is
 * named under this host's resource prefix, like the device networks.
 */
const forgetEgressContainers = async (
  manager: EntityManager,
  resourcePrefix: string,
) => {
  const gateways = (await manager.query(
    'SELECT id FROM egress_gateways',
  )) as Array<{ id: string }>;
  for (const { id } of gateways) {
    await manager.query(
      'UPDATE egress_gateways SET lastContainerId = NULL, egressNetworkName = ? WHERE id = ?',
      [egressNetworkNameFor(resourcePrefix, id), id],
    );
  }
};

/**
 * The containers stayed behind, so every workspace is stopped without one. Its network and its home
 * are named under this host's resource prefix, where a home that is already here is found again.
 */
const stopWorkspaces = async (
  manager: EntityManager,
  resourcePrefix: string,
): Promise<PreparedOrchestratorSummary['workspaces']> => {
  const rows = (await manager.query(
    'SELECT id, hostId, name, keepHome FROM container_workspaces ORDER BY name, id',
  )) as Array<{ id: string; hostId: string; name: string; keepHome: number }>;
  const workspaces: PreparedOrchestratorSummary['workspaces'] = [];
  for (const { id, hostId, name, keepHome } of rows) {
    const names = workspaceResourceNames(resourcePrefix, id);
    const homeVolume = keepHome ? names.keptHome : names.temporaryHome;
    await manager.query(
      `UPDATE container_workspaces
       SET desiredState = 'stopped', containerId = NULL, reservation = NULL, cleanRun = 0,
           networkName = ?, homeVolume = ?
       WHERE id = ?`,
      [names.network, homeVolume, id],
    );
    workspaces.push({
      id,
      name,
      // The files of one behind an agent are on that agent's host.
      homeVolume: keepHome && hostId === localHostId ? homeVolume : null,
    });
  }
  return workspaces;
};

/**
 * Interrupted runs do not resume after a restore, so the routes they switched go back now, the
 * way recovery after a restart puts them back: newest record first, so a device ends on the
 * route it had before its earliest run. A gateway deleted since leaves the device on its
 * current gateway rather than Direct.
 */
const applyPendingEgressRestores = async (manager: EntityManager) => {
  const records = (await manager.query(
    `SELECT id, deviceId, previousGatewayId FROM automation_run_egress_restores
     WHERE applied = 0 ORDER BY createdAt DESC, rowid DESC`,
  )) as Array<{
    id: string;
    deviceId: string;
    previousGatewayId: string | null;
  }>;
  for (const record of records) {
    await manager.query(
      `UPDATE android_devices SET egressGatewayId = ?
       WHERE id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM egress_gateways WHERE id = ?))`,
      [
        record.previousGatewayId,
        record.deviceId,
        record.previousGatewayId,
        record.previousGatewayId,
      ],
    );
    await manager.query(
      `UPDATE automation_run_egress_restores SET applied = 1, appliedAt = ${now} WHERE id = ?`,
      [record.id],
    );
  }
};

const routedDevices = async (manager: EntityManager) =>
  (await manager.query(
    `SELECT device.id, device.name, gateway.name AS gatewayName, gateway.containerName
     FROM android_devices device
     JOIN egress_gateways gateway ON gateway.id = device.egressGatewayId
     ORDER BY device.name, device.id`,
  )) as PreparedOrchestratorSummary['egressRoutes'];

const listAgentHosts = async (manager: EntityManager) =>
  (await manager.query(
    `SELECT id, name FROM libvirt_hosts WHERE kind = 'agent' ORDER BY name, id`,
  )) as PreparedOrchestratorSummary['agentHosts'];

const countRest = async (manager: EntityManager) => {
  const count = async (table: string) => {
    const [row] = (await manager.query(
      `SELECT COUNT(*) AS total FROM ${table}`,
    )) as Array<{ total: number }>;
    return row?.total ?? 0;
  };
  return {
    workflows: await count('automations'),
    virtualMachineHosts: await count('libvirt_hosts'),
    containerTemplates: await count('container_workspace_templates'),
    remoteDesktops: await count('remote_desktops'),
  };
};

/** Files for image builds keep their names, in this host's uploads directory. */
const moveBuildFiles = async (manager: EntityManager, uploadsDir: string) => {
  const files = (await manager.query(
    'SELECT id, storedPath FROM container_image_build_context_files',
  )) as Array<{ id: string; storedPath: string }>;
  for (const { id, storedPath } of files)
    await manager.query(
      'UPDATE container_image_build_context_files SET storedPath = ? WHERE id = ?',
      [join(uploadsDir, BUILD_FILES_DIRECTORY, basename(storedPath)), id],
    );
};

/**
 * Caches measured on the source host describe nothing here. Unfinished image builds ran
 * there, so they fail the way a restart fails them; their recipes and history stay.
 */
const clearHostLocalState = async (manager: EntityManager) => {
  await manager.query('DELETE FROM docker_volume_sizes');
  await manager.query('DELETE FROM container_image_runtime_metadata');
  await manager.query('DELETE FROM backup_jobs');
  // Claims follow the machines seen running; one of a host that stays out of reach would count for ever.
  await manager.query('DELETE FROM virtual_machine_claims');
  // A host keeps the key of its agent, but a token that was open then must not enrol another.
  await manager.query(
    `UPDATE host_agents
     SET enrolmentTokenHash = NULL, enrolmentExpiresAt = NULL, enrolmentKeyHash = NULL`,
  );
  await manager.query(
    `UPDATE container_image_build_jobs
     SET status = 'failed', error = ?, finishedAt = ${now}, updatedAt = ${now},
         logTail = substr(
           CASE WHEN logTail = '' THEN ? ELSE logTail || char(10) || ? END,
           -${buildLogTailMaxLength}
         )
     WHERE status IN ('queued', 'running')`,
    [interruptedBuildMessage, buildFailedLine, buildFailedLine],
  );
};

/**
 * Brings a staged orchestrator database from a backup up to this build's schema and makes it
 * safe to start on this host: nothing runs, nothing is reserved, and nothing refers to the
 * source host's containers, caches or attachments.
 */
export const prepareStagedOrchestratorDatabase = async (
  path: string,
  options: StagedPreparationOptions,
): Promise<PreparedOrchestratorSummary> => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: path,
    fileMustExist: true,
    migrations: orchestratorMigrations,
  }).initialize();
  try {
    await refuseNewerOrchestratorDatabase(db);
    const applied = await db.runMigrations({ transaction: 'all' });
    const devices = (await db.query(
      `SELECT id, name, ownerUserId, containerImage, profileMode, profileName, savedProfilesJson
       FROM android_devices ORDER BY name, id`,
    )) as StagedDeviceRow[];
    const missing = await missingImages(devices, options.imageExists);
    const { interruptedRuns, ...listed } = await db.transaction(
      async (manager) => {
        await stopDevices(manager, devices, missing, options.resourcePrefix);
        await clearHostLocalState(manager);
        await moveBuildFiles(manager, options.uploadsDir);
        await forgetEgressContainers(manager, options.resourcePrefix);
        const interruptedRuns = await interruptActiveRuns(manager);
        await applyPendingEgressRestores(manager);
        return {
          interruptedRuns,
          workspaces: await stopWorkspaces(manager, options.resourcePrefix),
          externalDevices: await detachExternalDevices(manager),
          egressRoutes: await routedDevices(manager),
          agentHosts: await listAgentHosts(manager),
          counts: await countRest(manager),
        };
      },
    );
    return {
      appliedMigrations: applied.map(({ name }) => name),
      devices: devices.map((device) => {
        const names = runtimeResourceNames(
          { id: device.id },
          options.resourcePrefix,
        );
        return {
          id: device.id,
          name: device.name,
          ownerUserId: device.ownerUserId,
          containerImage: device.containerImage,
          volumes: persistentVolumes(device, names.volumeFor),
          imageMissing: missing.has(device.containerImage),
        };
      }),
      ...listed,
      interruptedRuns,
    };
  } finally {
    await db.destroy();
  }
};
