import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, posix } from 'node:path';
import { Transform } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import {
  runtimeResourceNames,
  selectApplicationProfile,
} from '../../android-apps/contracts/runtime-resource-naming';
import type { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import { getErrorMessage } from '../../common/error-message';
import { writeHashedUpload } from '../../common/write-hashed-upload';
import type { DockerVolumeArchivePort } from '../../docker/contracts/docker-volume-archive.port';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import type { BackupManifest } from '../archive/manifest';
import { compactTimestamp, isBackupFileName } from '../files/backup-file-names';
import {
  STAGED_PATHS,
  preflightStagingDir,
  readRestoreMarker,
  readRestoreStaging,
  removeRestoreMarker,
  writeRestoreResult,
  type RestoreEntryPoint,
  type RestoreRequester,
  type RestoreResult,
  type RestoreStagingRecord,
} from './restore-files';
import type { RestoreStagerPort } from './restore-stager.port';
import { checksumTree, refuseEnvironmentKeys } from './restore-stager';
import {
  readRestoreJournal,
  removeRestoreJournal,
  RestoreJournalWriter,
  type RestoreJournal,
  type RestoreJournalStep,
} from './restore-journal';
import {
  chownTree,
  directoryEntries,
  movePath,
  partialMovePath,
  pathExists,
  type FileOwner,
} from './restore-state-files';

/** Where this host keeps the state a restore replaces. */
export interface RestoreLayout {
  backupsDir: string;
  resourcePrefix: string;
  uploadsDir: string;
  web: {
    databasePath: string;
    deviceIconsDir: string;
    mfaKeyPath: string;
    /** Web runs as its own user; restored web files get it when the restore runs as root. */
    owner: FileOwner | null;
  };
  orchestrator: {
    databasePath: string;
    settingsPath: string;
    runtimeSnapshotsDir: string;
  };
  /** Null when this host has no workflow keyring file. */
  workflowKeyringPath: string | null;
  /** Null when the external ADB key is not available on this host. */
  externalAdbKeysDir: string | null;
}

export interface RestoreCoordinatorDependencies {
  volumes: DockerVolumeArchivePort;
  stager: RestoreStagerPort;
  layout: RestoreLayout;
  now?: () => Date;
  log?: (message: string) => void;
}

/** One file or directory of the current state; companions are SQLite side files that are moved aside but never swapped in. */
interface StateSlot {
  name: string;
  live: string;
  staged: string | null;
  companions: string[];
  owner: FileOwner | null;
}

type VolumeCopyStep = Extract<RestoreJournalStep, { kind: 'volume_copy' }>;

interface RestoredVolume {
  applicationId: string;
  volumeName: string;
  profiles: string[];
}

interface ApplyRequest {
  staging: RestoreStagingRecord;
  archivePath: string;
  keepCurrentDeviceData: boolean;
  entryPoint: RestoreEntryPoint;
  requestedBy: RestoreRequester | null;
  signal: AbortSignal;
}

const SQLITE_COMPANIONS = ['-wal', '-shm', '-journal'];
const PRE_RESTORE_COMPONENT = 'pre-restore';

const markerSchema = z.object({
  preflightId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  fileName: z.string().refine(isBackupFileName),
  keepCurrentDeviceData: z.boolean(),
  entryPoint: z.enum(['console', 'setup']),
  requestedBy: z.object({ userId: z.string(), label: z.string() }).nullable(),
  requestedAt: z.string(),
});

class StateChangedError extends Error {}

/**
 * Steps 7–11 of a restore, run offline while neither web nor the
 * orchestrator has a database open: moves the current state to a dated
 * folder, swaps in the staged files, restores each volume under the current
 * resource prefix and the APKs, and writes the result. Any failure after
 * the first change rolls every change back.
 */
export class RestoreCoordinator {
  private readonly layout: RestoreLayout;
  private readonly now: () => Date;

  constructor(private readonly deps: RestoreCoordinatorDependencies) {
    this.layout = deps.layout;
    this.now = deps.now ?? (() => new Date());
  }

  /**
   * Applies the restore the console or setup screen scheduled, from its
   * preflight's staged files. Returns null when none is pending. The marker
   * is removed whatever the outcome, so a failing restore never repeats.
   */
  async applyPending(signal: AbortSignal): Promise<RestoreResult | null> {
    const { backupsDir } = this.layout;
    const recovered = await this.recoverInterrupted();
    if (recovered) {
      await this.discardPendingMarker();
      return recovered;
    }
    let raw: unknown;
    try {
      raw = await readRestoreMarker(backupsDir);
    } catch (error) {
      raw = { unreadable: getErrorMessage(error) };
    }
    if (raw === null) return null;
    try {
      const parsed = markerSchema.safeParse(raw);
      if (!parsed.success)
        return await this.finish(
          null,
          failedRestoreResult(
            { ...unreadableMarkerSource(raw), manifest: null },
            'The restore request is unreadable; nothing was changed.',
            this.now(),
            this.now(),
          ),
        );
      const marker = parsed.data;
      const stagingDir = preflightStagingDir(backupsDir, marker.preflightId);
      try {
        const staging = await readRestoreStaging(stagingDir).catch(() => null);
        if (!staging)
          return await this.finish(
            null,
            failedRestoreResult(
              { ...marker, manifest: null },
              'The checked backup files of this restore are gone; nothing was changed. Check the backup again and restore it.',
              this.now(),
              this.now(),
            ),
          );
        return await this.apply({
          staging,
          archivePath: join(backupsDir, marker.fileName),
          keepCurrentDeviceData: marker.keepCurrentDeviceData,
          entryPoint: marker.entryPoint,
          requestedBy: marker.requestedBy,
          signal,
        });
      } finally {
        await rm(stagingDir, { recursive: true, force: true });
      }
    } finally {
      await removeRestoreMarker(backupsDir);
    }
  }

  /**
   * The command-line restore: stages the backup (steps 1–6), then applies it.
   * Throws RestoreRefusedError when staging refuses; nothing has changed then.
   */
  async restoreFile(request: {
    archivePath: string;
    passphrase?: string;
    keepCurrentDeviceData: boolean;
    signal: AbortSignal;
    onPhase?: (phase: string) => void;
  }): Promise<RestoreResult> {
    const recovered = await this.recoverInterrupted();
    if (recovered) return recovered;
    const stagingDir = join(
      this.layout.backupsDir,
      '.restore',
      `cli-${randomUUID()}`,
    );
    try {
      await this.deps.stager.stage({
        archivePath: request.archivePath,
        passphrase: request.passphrase,
        stagingDir,
        signal: request.signal,
        actorLabel: 'Command-line restore',
        onPhase: request.onPhase,
      });
      const staging = await readRestoreStaging(stagingDir);
      if (!staging) throw new Error('The staged restore was not recorded.');
      return await this.apply({
        staging,
        archivePath: request.archivePath,
        keepCurrentDeviceData: request.keepCurrentDeviceData,
        entryPoint: 'cli',
        requestedBy: null,
        signal: request.signal,
      });
    } finally {
      await rm(stagingDir, { recursive: true, force: true });
    }
  }

  private async apply(request: ApplyRequest): Promise<RestoreResult> {
    const { staging, signal } = request;
    const { manifest } = staging;
    const startedAt = this.now();
    const stamp = compactTimestamp(startedAt);
    const base = restoreResultBase(
      {
        entryPoint: request.entryPoint,
        requestedBy: request.requestedBy,
        fileName: staging.archive.fileName,
        manifest,
      },
      startedAt,
    );

    let reader: BackupArchiveReader;
    try {
      signal.throwIfAborted();
      refuseEnvironmentKeys();
      await this.checkStagedFiles(staging);
      reader = await this.openArchive(request.archivePath, staging);
    } catch (error) {
      return this.finish(
        null,
        failedRestoreResult(
          {
            entryPoint: request.entryPoint,
            requestedBy: request.requestedBy,
            fileName: staging.archive.fileName,
            manifest,
          },
          `${getErrorMessage(error)} Nothing was changed.`,
          startedAt,
          this.now(),
        ),
      );
    }

    let journal: RestoreJournalWriter | null = null;
    let preRestoreDir: string | null = null;
    try {
      if (
        manifest.volumes.length &&
        !(await this.deps.volumes.helperAvailable())
      )
        throw new Error(
          'Device data cannot be restored because no volume helper image is available.',
        );
      this.log('Moving the current state aside.');
      const slots = await this.stateSlots(staging.stagingDir);
      preRestoreDir = await this.createPreRestoreDir(stamp, base.id, slots);
      journal = new RestoreJournalWriter(this.layout.backupsDir, {
        restore: base,
        keepCurrentDeviceData: request.keepCurrentDeviceData,
        stagingDir: staging.stagingDir,
        preRestoreDir,
        steps: [],
        outcome: null,
      });
      await journal.save();
      await this.moveAside(slots, preRestoreDir, journal);
      this.log('Swapping in the restored state.');
      await this.swapIn(slots, journal);
      const { restored, copies, emptiedWithoutCopy } =
        await this.restoreVolumes(reader, request, stamp, base.id, journal);
      await writeVolumeNamesBack(
        this.layout.orchestrator.databasePath,
        restored,
      );
      await this.restoreApks(reader, manifest, journal, signal);
      return await this.finish(journal, {
        ...base,
        status: 'succeeded',
        completedAt: this.now().toISOString(),
        preRestoreFolder: basename(preRestoreDir),
        preRestoreVolumes: copies,
        deviceDataRollbackAvailable: !emptiedWithoutCopy,
        warnings: this.warnings(
          staging,
          await this.untrackedVolumes(staging, restored),
        ),
      });
    } catch (error) {
      let status: RestoreResult['status'] = 'rolled_back';
      let message = getErrorMessage(error);
      this.log(`The restore failed: ${message} Rolling back.`);
      try {
        if (journal) await this.rollback(journal);
        else if (preRestoreDir)
          await rm(preRestoreDir, { recursive: true, force: true });
        message = `${message} The previous state was restored.`;
      } catch (rollbackError) {
        status = 'failed';
        message = `${message} Rolling back also failed: ${getErrorMessage(rollbackError)}`;
      }
      return this.finish(journal, {
        ...base,
        ...rollbackOutcome(status, preRestoreDir, journal?.steps ?? []),
        completedAt: this.now().toISOString(),
        deviceDataRollbackAvailable:
          status === 'rolled_back' && request.keepCurrentDeviceData,
        warnings: this.warnings(staging, []),
        error: message,
      });
    } finally {
      reader.close();
    }
  }

  /** The staged files must be exactly the ones the preflight checked. */
  private async checkStagedFiles(staging: RestoreStagingRecord) {
    const actual = await checksumTree(
      staging.stagingDir,
      STAGED_PATHS.root,
    ).catch(() => null);
    if (!actual || !isDeepStrictEqual(actual, staging.stagedChecksums))
      throw new StateChangedError(
        'The checked backup files changed since the backup was checked.',
      );
  }

  /** The archive still holds the volumes and APKs; it must be the one that was checked. */
  private async openArchive(path: string, staging: RestoreStagingRecord) {
    const size = await stat(path).then(
      (info) => info.size,
      () => null,
    );
    if (size !== staging.archive.sizeBytes)
      throw new StateChangedError(
        `The backup file ${staging.archive.fileName} changed or is gone since it was checked.`,
      );
    const reader = await BackupArchiveReader.open(path);
    try {
      const manifest: unknown = JSON.parse(
        JSON.stringify(await reader.readManifest()),
      );
      if (!isDeepStrictEqual(manifest, staging.manifest))
        throw new StateChangedError(
          `The backup file ${staging.archive.fileName} changed since it was checked.`,
        );
      return reader;
    } catch (error) {
      reader.close();
      throw error;
    }
  }

  private async stateSlots(stagingDir: string): Promise<StateSlot[]> {
    const { web, orchestrator } = this.layout;
    const staged = async (relativePath: string) => {
      const path = join(stagingDir, ...relativePath.split('/'));
      return (await pathExists(path)) ? path : null;
    };
    const slots: StateSlot[] = [
      {
        name: 'web/web.sqlite',
        live: web.databasePath,
        staged: await staged(STAGED_PATHS.webDatabase),
        companions: SQLITE_COMPANIONS,
        owner: web.owner,
      },
      {
        name: 'web/device-icons',
        live: web.deviceIconsDir,
        staged: await staged(STAGED_PATHS.webDeviceIcons),
        companions: [],
        owner: web.owner,
      },
      {
        name: 'web/mfa-encryption-key',
        live: web.mfaKeyPath,
        staged: await staged(STAGED_PATHS.webMfaKey),
        companions: [],
        owner: web.owner,
      },
      {
        name: 'orchestrator/orchestrator.sqlite',
        live: orchestrator.databasePath,
        staged: await staged(STAGED_PATHS.orchestratorDatabase),
        companions: SQLITE_COMPANIONS,
        owner: null,
      },
      {
        name: 'orchestrator/orchestrator-settings.json',
        live: orchestrator.settingsPath,
        staged: await staged(STAGED_PATHS.orchestratorSettings),
        companions: [],
        owner: null,
      },
      {
        name: 'orchestrator/runtime-snapshots',
        live: orchestrator.runtimeSnapshotsDir,
        staged: await staged(STAGED_PATHS.runtimeSnapshots),
        companions: [],
        owner: null,
      },
    ];
    if (this.layout.workflowKeyringPath)
      slots.push({
        name: 'secrets/workflow-input-keys',
        live: this.layout.workflowKeyringPath,
        staged: await staged(STAGED_PATHS.workflowKeyring),
        companions: [],
        owner: null,
      });
    // The key directory is a mount point, so its files move one by one. A
    // backup without the key leaves this host's key in place.
    const keysDir = this.layout.externalAdbKeysDir;
    const stagedKeys = await staged(STAGED_PATHS.externalAdbKeys);
    if (keysDir && stagedKeys) {
      const owner = await keysOwner(keysDir);
      const names = new Set([
        ...(await directoryEntries(keysDir)),
        ...(await directoryEntries(stagedKeys)),
      ]);
      for (const name of [...names].sort())
        slots.push({
          name: `secrets/external-adb-keys/${name}`,
          live: join(keysDir, name),
          staged: await staged(posix.join(STAGED_PATHS.externalAdbKeys, name)),
          companions: [],
          owner,
        });
    }
    return slots;
  }

  /** `pre-restore-<timestamp>/`, with a note of where each item came from. */
  private async createPreRestoreDir(
    stamp: string,
    restoreId: string,
    slots: StateSlot[],
  ) {
    let dir = join(this.layout.backupsDir, `pre-restore-${stamp}`);
    for (let suffix = 2; await pathExists(dir); suffix += 1)
      dir = join(this.layout.backupsDir, `pre-restore-${stamp}-${suffix}`);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(
      join(dir, 'pre-restore.json'),
      `${JSON.stringify(
        {
          restoreId,
          createdAt: this.now().toISOString(),
          items: slots.map(({ name, live }) => ({ name, path: live })),
        },
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );
    return dir;
  }

  private async moveAside(
    slots: StateSlot[],
    preRestoreDir: string,
    journal: RestoreJournalWriter,
  ) {
    for (const slot of slots)
      for (const suffix of ['', ...slot.companions]) {
        const from = `${slot.live}${suffix}`;
        if (!(await pathExists(from))) continue;
        const to = join(preRestoreDir, ...`${slot.name}${suffix}`.split('/'));
        await journal.record({ kind: 'moved', from, to, owner: slot.owner });
        await movePath(from, to);
      }
  }

  private async swapIn(slots: StateSlot[], journal: RestoreJournalWriter) {
    for (const slot of slots) {
      if (!slot.staged) continue;
      await journal.record({
        kind: 'placed',
        path: slot.live,
        companions: slot.companions,
      });
      await movePath(slot.staged, slot.live);
      if (slot.owner) await chownTree(slot.live, slot.owner);
    }
  }

  /**
   * Step 9: each volume entry goes into the volume its profiles use under
   * the current prefix. An existing volume is copied aside (unless the
   * administrator opted out) and emptied; a missing one is created.
   */
  private async restoreVolumes(
    reader: BackupArchiveReader,
    request: ApplyRequest,
    stamp: string,
    restoreId: string,
    journal: RestoreJournalWriter,
  ) {
    const { volumes } = this.deps;
    const { manifest, orchestrator } = request.staging;
    const { signal } = request;
    const restored: RestoredVolume[] = [];
    const copies: string[] = [];
    let emptiedWithoutCopy = false;
    for (const entry of manifest.volumes) {
      signal.throwIfAborted();
      const device = orchestrator.devices.find(
        ({ id }) => id === entry.applicationId,
      );
      if (!device) {
        this.log(
          `Skipping data of ${entry.applicationName}: the restored database has no such device.`,
        );
        continue;
      }
      const volumeName =
        device.volumes.find(({ profiles }) =>
          profiles.some((profile) => entry.profiles.includes(profile)),
        )?.volumeName ??
        runtimeResourceNames(
          { id: device.id },
          this.layout.resourcePrefix,
        ).volumeFor(entry.profiles[0]);
      if (restored.some((volume) => volume.volumeName === volumeName)) continue;
      this.log(`Restoring the data of ${device.name} into ${volumeName}.`);
      if (await volumes.volumeExists(volumeName)) {
        if (request.keepCurrentDeviceData) {
          const copy = `${volumeName}-pre-restore-${stamp}`;
          const step: VolumeCopyStep = {
            kind: 'volume_copy',
            volume: volumeName,
            copy,
            copied: false,
          };
          await journal.record(step);
          await volumes.createVolume({
            name: copy,
            component: PRE_RESTORE_COMPONENT,
            labels: {
              'com.rebroid.restore.id': restoreId,
              'com.rebroid.restore.source-volume': volumeName,
            },
          });
          await volumes.copyVolume({
            sourceVolume: volumeName,
            targetVolume: copy,
            signal,
          });
          step.copied = true;
          await journal.save();
          copies.push(copy);
        } else {
          emptiedWithoutCopy = true;
        }
        await volumes.emptyVolume({ volumeName, signal });
      } else {
        await journal.record({ kind: 'volume_created', volume: volumeName });
        await volumes.createDeviceVolume({
          applicationId: device.id,
          volumeName,
          profileName: entry.profiles[0],
        });
      }
      await this.importVolume(
        reader,
        manifest,
        entry.entry,
        volumeName,
        signal,
      );
      restored.push({
        applicationId: device.id,
        volumeName,
        profiles: entry.profiles,
      });
    }
    return { restored, copies, emptiedWithoutCopy };
  }

  /** Streams the entry into the volume and checks it against the manifest as it goes. */
  private async importVolume(
    reader: BackupArchiveReader,
    manifest: BackupManifest,
    entryName: string,
    volumeName: string,
    signal: AbortSignal,
  ) {
    const expected = manifest.entries.find(({ name }) => name === entryName);
    const hash = createHash('sha256');
    const source = await reader.openEntry(entryName, signal);
    const hashing = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    source.on('error', (error) => hashing.destroy(error));
    source.pipe(hashing);
    try {
      await this.deps.volumes.importVolume({
        volumeName,
        source: hashing,
        signal,
      });
    } finally {
      source.destroy();
    }
    if (hash.digest('hex') !== expected?.sha256)
      throw new Error(
        `The backup entry ${entryName} does not match the checked backup.`,
      );
  }

  /**
   * Step 10: APKs go into the content-hash store. The orchestrator is not
   * running, so nothing else publishes or deletes an APK meanwhile.
   */
  private async restoreApks(
    reader: BackupArchiveReader,
    manifest: BackupManifest,
    journal: RestoreJournalWriter,
    signal: AbortSignal,
  ) {
    if (!manifest.apks.length) return;
    this.log('Restoring uploaded APKs.');
    const apkDir = join(this.layout.uploadsDir, 'apks');
    await mkdir(apkDir, { recursive: true, mode: 0o700 });
    for (const apk of manifest.apks) {
      signal.throwIfAborted();
      const target = join(apkDir, `${apk.sha256}.apk`);
      const temporary = join(apkDir, `.${randomUUID()}.upload`);
      try {
        const { sha256 } = await writeHashedUpload(
          await reader.openEntry(apk.entry, signal),
          temporary,
          Number.MAX_SAFE_INTEGER,
          () => new Error('Unreachable size limit.'),
        );
        if (sha256 !== apk.sha256)
          throw new Error(
            `The backup entry ${apk.entry} does not match the checked backup.`,
          );
        if (!(await pathExists(target)))
          await journal.record({ kind: 'apk', path: target });
        await rename(temporary, target);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }

  /**
   * Device data volumes under this prefix that the restored database does
   * not use, such as volumes of devices it lacks or a device's volume under
   * an older name. They are left alone.
   */
  private async untrackedVolumes(
    staging: RestoreStagingRecord,
    restored: RestoredVolume[],
  ) {
    const tracked = new Set([
      ...staging.orchestrator.devices.flatMap(({ volumes }) =>
        volumes.map(({ volumeName }) => volumeName),
      ),
      ...restored.map(({ volumeName }) => volumeName),
    ]);
    try {
      return (await this.deps.volumes.listVolumes())
        .filter(
          ({ name, labels }) =>
            labels['com.rebroid.managed'] === 'true' &&
            labels['com.rebroid.component'] === 'volume' &&
            labels['com.rebroid.resource-prefix'] ===
              this.layout.resourcePrefix &&
            !tracked.has(name),
        )
        .map(({ name }) => name)
        .sort();
    } catch (error) {
      this.log(`Could not list untracked volumes: ${getErrorMessage(error)}`);
      return [];
    }
  }

  /**
   * Undoes every journal step not undone yet, newest first, carrying on past
   * failures; throws if any failed. Each step is written before its change,
   * so a step may never have happened: undoing it then changes nothing.
   */
  private async rollback(journal: RestoreJournalWriter) {
    const failures: string[] = [];
    for (const step of [...journal.steps].reverse()) {
      if (step.undone) continue;
      try {
        await this.undo(step);
        step.undone = true;
        await journal.save();
      } catch (error) {
        failures.push(getErrorMessage(error));
      }
    }
    if (failures.length) throw new Error(failures.join(' '));
    await rm(journal.journal.preRestoreDir, { recursive: true, force: true });
  }

  private async undo(step: RestoreJournalStep) {
    const { volumes } = this.deps;
    const signal = new AbortController().signal;
    switch (step.kind) {
      case 'apk':
        await rm(step.path, { force: true });
        break;
      case 'placed':
        for (const suffix of ['', ...step.companions])
          await rm(`${step.path}${suffix}`, { recursive: true, force: true });
        await rm(partialMovePath(step.path), { recursive: true, force: true });
        break;
      case 'moved':
        // Without the moved copy, the move never completed and the original is in place.
        await rm(partialMovePath(step.to), { recursive: true, force: true });
        if (!(await pathExists(step.to))) break;
        await rm(step.from, { recursive: true, force: true });
        await movePath(step.to, step.from);
        if (step.owner) await chownTree(step.from, step.owner);
        break;
      case 'volume_created':
        await volumes.removeVolume(step.volume);
        break;
      case 'volume_copy':
        if (step.copied) {
          await volumes.emptyVolume({ volumeName: step.volume, signal });
          await volumes.copyVolume({
            sourceVolume: step.copy,
            targetVolume: step.volume,
            signal,
          });
        }
        await volumes.removeVolume(step.copy);
        break;
    }
  }

  /**
   * A restore whose process died leaves its journal behind. Rolls its
   * changes back and records the result, or records the result it had
   * already settled on. Returns null when no restore was interrupted.
   */
  private async recoverInterrupted(): Promise<RestoreResult | null> {
    const { backupsDir } = this.layout;
    let saved: RestoreJournal | null;
    try {
      saved = await readRestoreJournal(backupsDir);
    } catch (error) {
      const now = this.now();
      const result = await this.finish(
        null,
        failedRestoreResult(
          {
            entryPoint: 'console',
            requestedBy: null,
            fileName: '',
            manifest: null,
          },
          `${getErrorMessage(error)} A restore was interrupted; files and device data may mix the previous and the restored state. The previous state is in the newest pre-restore folder.`,
          now,
          now,
        ),
      );
      await removeRestoreJournal(backupsDir);
      return result;
    }
    if (!saved) return null;
    const journal = new RestoreJournalWriter(backupsDir, saved);
    if (saved.outcome) {
      await writeRestoreResult(backupsDir, saved.outcome);
      await removeRestoreJournal(backupsDir);
      return saved.outcome;
    }
    this.log('A restore was interrupted before it finished. Rolling it back.');
    let status: RestoreResult['status'] = 'rolled_back';
    let message =
      'The restore was interrupted before it finished. Its changes were rolled back and the previous state was restored.';
    try {
      await this.rollback(journal);
    } catch (rollbackError) {
      status = 'failed';
      message = `The restore was interrupted before it finished, and rolling it back failed: ${getErrorMessage(rollbackError)}`;
    }
    await rm(saved.stagingDir, { recursive: true, force: true });
    return this.finish(journal, {
      ...saved.restore,
      ...rollbackOutcome(status, saved.preRestoreDir, saved.steps),
      completedAt: this.now().toISOString(),
      deviceDataRollbackAvailable:
        status === 'rolled_back' && saved.keepCurrentDeviceData,
      warnings: emptyWarnings([]),
      error: message,
    });
  }

  /** Drops the scheduled restore and its staged files. */
  private async discardPendingMarker() {
    const { backupsDir } = this.layout;
    const marker = markerSchema.safeParse(
      await readRestoreMarker(backupsDir).catch(() => null),
    );
    if (marker.success)
      await rm(preflightStagingDir(backupsDir, marker.data.preflightId), {
        recursive: true,
        force: true,
      });
    await removeRestoreMarker(backupsDir);
  }

  private warnings(
    staging: RestoreStagingRecord,
    untrackedVolumes: string[],
  ): RestoreResult['warnings'] {
    return {
      apiTokens: staging.web.apiTokenCount,
      skippedDevices: staging.manifest.skippedDevices,
      imagesToRebuild: staging.orchestrator.devices
        .filter(({ imageMissing }) => imageMissing)
        .map(({ id, name, containerImage }) => ({
          deviceId: id,
          name,
          image: containerImage,
        })),
      reattachDevices: staging.orchestrator.externalDevices.map(
        ({ id, name }) => ({ deviceId: id, name }),
      ),
      egressRoutes: staging.orchestrator.egressRoutes.map(
        ({ id, ...route }) => ({ deviceId: id, ...route }),
      ),
      untrackedVolumes,
    };
  }

  /**
   * Step 11: the result lives in the backups directory, outside both
   * databases. The journal keeps it until it is written, so a restore that
   * dies now is not rolled back on the next start.
   */
  private async finish(
    journal: RestoreJournalWriter | null,
    result: RestoreResult,
  ) {
    await mkdir(this.layout.backupsDir, { recursive: true, mode: 0o700 });
    if (journal) {
      journal.journal.outcome = result;
      await journal.save();
    }
    await writeRestoreResult(this.layout.backupsDir, result);
    if (journal) await removeRestoreJournal(this.layout.backupsDir);
    this.log(
      result.error
        ? `Restore ${result.status}: ${result.error}`
        : `Restore ${result.status}.`,
    );
    return result;
  }

  private log(message: string) {
    this.deps.log?.(message);
  }
}

interface RestoreResultSource {
  entryPoint: RestoreEntryPoint;
  requestedBy: RestoreRequester | null;
  fileName: string;
  manifest: BackupManifest | null;
}

const restoreResultBase = (source: RestoreResultSource, startedAt: Date) => ({
  id: randomUUID(),
  entryPoint: source.entryPoint,
  requestedBy: source.requestedBy,
  startedAt: startedAt.toISOString(),
  backup: {
    fileName: source.fileName,
    createdAt: source.manifest?.createdAt ?? '',
    rebroidVersion: source.manifest?.rebroidVersion ?? '',
  },
});

const emptyWarnings = (
  skippedDevices: BackupManifest['skippedDevices'],
): RestoreResult['warnings'] => ({
  apiTokens: 0,
  skippedDevices,
  imagesToRebuild: [],
  reattachDevices: [],
  egressRoutes: [],
  untrackedVolumes: [],
});

/** After a failed rollback, the moved state and the volume copies stay for the operator. */
const rollbackOutcome = (
  status: RestoreResult['status'],
  preRestoreDir: string | null,
  steps: RestoreJournalStep[],
) =>
  status === 'failed'
    ? {
        status,
        preRestoreFolder: preRestoreDir ? basename(preRestoreDir) : null,
        preRestoreVolumes: steps.flatMap((step) =>
          step.kind === 'volume_copy' && step.copied ? [step.copy] : [],
        ),
      }
    : { status, preRestoreFolder: null, preRestoreVolumes: [] };

/** What an unreadable restore request still tells about itself. */
function unreadableMarkerSource(raw: unknown) {
  const fields =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const requestedBy = z
    .object({ userId: z.string(), label: z.string() })
    .safeParse(fields.requestedBy);
  return {
    entryPoint:
      fields.entryPoint === 'setup' ? ('setup' as const) : ('console' as const),
    requestedBy: requestedBy.success ? requestedBy.data : null,
    fileName:
      typeof fields.fileName === 'string' && isBackupFileName(fields.fileName)
        ? fields.fileName
        : '',
  };
}

/** The result of a restore that stopped before it changed anything. */
export function failedRestoreResult(
  source: RestoreResultSource,
  error: string,
  startedAt: Date,
  completedAt = new Date(),
): RestoreResult {
  return {
    ...restoreResultBase(source, startedAt),
    status: 'failed',
    completedAt: completedAt.toISOString(),
    preRestoreFolder: null,
    preRestoreVolumes: [],
    deviceDataRollbackAvailable: false,
    warnings: emptyWarnings(source.manifest?.skippedDevices ?? []),
    error,
  };
}

/** Restored key files get the owner of the key directory when the restore runs as root. */
async function keysOwner(keysDir: string): Promise<FileOwner | null> {
  if (process.getuid?.() !== 0) return null;
  const info = await stat(keysDir);
  return { uid: info.uid, gid: info.gid };
}

/** Points each device at the restored volume of its active profile. */
async function writeVolumeNamesBack(
  databasePath: string,
  restored: RestoredVolume[],
) {
  if (!restored.length) return;
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: databasePath,
    fileMustExist: true,
  }).initialize();
  try {
    await db.transaction(async (manager) => {
      for (const applicationId of new Set(
        restored.map((volume) => volume.applicationId),
      )) {
        const [device] = (await manager.query(
          'SELECT profileMode, profileName FROM android_devices WHERE id = ?',
          [applicationId],
        )) as Array<{
          profileMode: ApplicationProfileMode;
          profileName: string | null;
        }>;
        if (!device) continue;
        const active = selectApplicationProfile(device).name;
        const volume = restored.find(
          (candidate) =>
            candidate.applicationId === applicationId &&
            candidate.profiles.includes(active),
        );
        if (volume)
          await manager.query(
            'UPDATE android_devices SET volumeName = ? WHERE id = ?',
            [volume.volumeName, applicationId],
          );
      }
    });
  } finally {
    await db.destroy();
  }
}
