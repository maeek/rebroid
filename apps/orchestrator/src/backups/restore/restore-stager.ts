import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import { readSettingsFile } from '../../settings/settings-file-format';
import { basename, dirname, join, posix, relative, sep } from 'node:path';
import { getErrorMessage } from '../../common/error-message';
import { isMissingFileError } from '../../common/errno';
import { knownOrchestratorMigrationNames } from '../../database/migrations';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../docker/contracts/docker-image-runtime.port';
import { BackupArchiveError } from '../archive/backup-archive-error';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import {
  BACKUP_SECRETS_ENTRY,
  PassphraseRequiredError,
  WrongPassphraseError,
  openBackupSecrets,
  type BackupSecretsPayload,
} from '../archive/backup-secrets';
import {
  checkBackupCompatibility,
  type BackupManifest,
} from '../archive/manifest';
import { prepareStagedOrchestratorDatabase } from './orchestrator-staged-preparer';
import {
  STAGED_PATHS,
  writeRestoreStaging,
  type RestoreStagingRecord,
} from './restore-files';
import {
  RestoreRefusedError,
  type RestoreStagerPort,
  type RestoreStagingPhase,
  type RestoreStagingProgress,
  type RestoreStagingResult,
} from './restore-stager.port';
import {
  runWebRestoreCli,
  stagedWebSummarySchema,
  webSupportedVersionSchema,
} from './web-restore-cli';

/** Keys an operator may manage in the environment; a restore cannot replace them. */
const ENVIRONMENT_KEY_VARIABLES = [
  'WORKFLOW_INPUT_ENCRYPTION_KEYS',
  'MFA_ENCRYPTION_KEY',
] as const;

const MAX_SECRETS_BYTES = 4 * 1024 * 1024;
/** Room for the migrations and preparers to grow the staged databases. */
const SPACE_MARGIN_BYTES = 64 * 1024 * 1024;

/** Archive entries the stager extracts, and where they go in the staging directory. */
const stagedEntryPath = (name: string) => {
  if (name === 'web/web.sqlite') return STAGED_PATHS.webDatabase;
  if (name.startsWith('web/device-icons/'))
    return posix.join(
      STAGED_PATHS.webDeviceIcons,
      name.slice('web/device-icons/'.length),
    );
  if (name === 'orchestrator/orchestrator.sqlite')
    return STAGED_PATHS.orchestratorDatabase;
  if (name === 'orchestrator/orchestrator-settings.json')
    return STAGED_PATHS.orchestratorSettings;
  if (name.startsWith('orchestrator/runtime-snapshots/'))
    return posix.join(
      STAGED_PATHS.runtimeSnapshots,
      name.slice('orchestrator/runtime-snapshots/'.length),
    );
  return null;
};

/**
 * Steps 1–6 of a restore: checks the archive, opens its secrets, checks the
 * host and schema compatibility, extracts the databases and files and runs
 * both apps' staged preparers. It only writes inside the staging directory.
 */
@Injectable()
export class RestoreStager implements RestoreStagerPort {
  constructor(
    private readonly config: ConfigService,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
  ) {}

  async stage(request: {
    archivePath: string;
    passphrase?: string;
    stagingDir: string;
    signal: AbortSignal;
    actorLabel?: string;
    onPhase?: (phase: RestoreStagingPhase) => void;
    onProgress?: (progress: RestoreStagingProgress) => void;
  }): Promise<RestoreStagingResult> {
    const { signal } = request;
    const reader = await refuseArchiveErrors(() =>
      BackupArchiveReader.open(request.archivePath),
    );
    try {
      const manifest = await refuseArchiveErrors(async () => {
        const read = await reader.readManifest();
        reader.checkListing(read);
        return read;
      });
      // The cheap checks come first, so a wrong passphrase or a newer backup
      // is reported before minutes of reading device data.
      request.onPhase?.('opening_secrets');
      const secrets = await openSecrets(reader, manifest, request.passphrase);
      refuseEnvironmentKeys();
      request.onPhase?.('checking_compatibility');
      await this.refuseIncompatible(manifest, signal);
      await refuseWithoutSpace(request.stagingDir, manifest);

      signal.throwIfAborted();
      await mkdir(request.stagingDir, { mode: 0o700 });
      try {
        request.onPhase?.('verifying');
        await this.verifyAndExtract(reader, manifest, request);
        return await this.prepare(manifest, secrets, request);
      } catch (error) {
        await rm(request.stagingDir, { recursive: true, force: true });
        throw error;
      }
    } finally {
      reader.close();
    }
  }

  /**
   * Checks every entry's checksum and, in the same pass, extracts the
   * databases and files into the staging directory.
   */
  private async verifyAndExtract(
    reader: BackupArchiveReader,
    manifest: BackupManifest,
    request: {
      stagingDir: string;
      signal: AbortSignal;
      onProgress?: (progress: RestoreStagingProgress) => void;
    },
  ) {
    const at = (path: string) => join(request.stagingDir, ...path.split('/'));
    const totalBytes = manifest.entries.reduce(
      (total, { sizeBytes }) => total + sizeBytes,
      0,
    );
    for (const directory of [
      STAGED_PATHS.webDeviceIcons,
      STAGED_PATHS.runtimeSnapshots,
    ])
      await mkdir(at(directory), { recursive: true, mode: 0o700 });
    await refuseArchiveErrors(() =>
      reader.verify(manifest, {
        signal: request.signal,
        onProgress: (bytesVerified) =>
          request.onProgress?.({ bytesVerified, totalBytes }),
        extract: async (name) => {
          const target = stagedEntryPath(name);
          if (!target) return null;
          await mkdir(dirname(at(target)), { recursive: true, mode: 0o700 });
          return createWriteStream(at(target), { flags: 'wx', mode: 0o600 });
        },
      }),
    );
    request.onProgress?.({ bytesVerified: totalBytes, totalBytes });
  }

  private async refuseIncompatible(
    manifest: BackupManifest,
    signal: AbortSignal,
  ) {
    const { webSchemaVersion } = await this.webCli(
      ['supported-version'],
      webSupportedVersionSchema,
      signal,
    );
    const compatibility = checkBackupCompatibility(manifest, {
      webSchemaVersion,
      orchestratorMigrations: knownOrchestratorMigrationNames(),
    });
    if (!compatibility.ok)
      throw new RestoreRefusedError(
        'backup_newer',
        `${compatibility.detail} Update Rebroid to ${compatibility.requiredVersion} or later to restore it.`,
        {
          reason: compatibility.reason,
          requiredVersion: compatibility.requiredVersion,
        },
      );
  }

  private async prepare(
    manifest: BackupManifest,
    secrets: BackupSecretsPayload,
    request: {
      archivePath: string;
      stagingDir: string;
      signal: AbortSignal;
      actorLabel?: string;
      onPhase?: (phase: RestoreStagingPhase) => void;
    },
  ): Promise<RestoreStagingResult> {
    const { stagingDir, signal } = request;
    const at = (path: string) => join(stagingDir, ...path.split('/'));
    for (const required of [
      STAGED_PATHS.webDatabase,
      STAGED_PATHS.orchestratorDatabase,
    ])
      if (!(await isFile(at(required))))
        throw new RestoreRefusedError(
          'archive_invalid',
          `The backup has no ${basename(required)}.`,
        );
    await writeSecrets(at, secrets);

    request.onPhase?.('preparing_web');
    const web = await this.webCli(
      [
        'prepare',
        at(STAGED_PATHS.webDatabase),
        '--backup-file',
        basename(request.archivePath),
        '--backup-created-at',
        manifest.createdAt,
        ...(request.actorLabel ? ['--actor-label', request.actorLabel] : []),
      ],
      stagedWebSummarySchema,
      signal,
    ).catch((error: unknown) => {
      signal.throwIfAborted();
      throw new RestoreRefusedError(
        'preparer_failed',
        `The backed-up web database could not be prepared: ${getErrorMessage(error)}`,
      );
    });
    request.onPhase?.('preparing_orchestrator');
    signal.throwIfAborted();
    const orchestrator = await prepareStagedOrchestratorDatabase(
      at(STAGED_PATHS.orchestratorDatabase),
      {
        resourcePrefix: this.config.getOrThrow<string>(
          'app.docker.resourcePrefix',
        ),
        imageExists: (ref) => this.images.imageExists(ref),
      },
    ).catch((error: unknown) => {
      throw new RestoreRefusedError(
        'preparer_failed',
        `The backed-up orchestrator database could not be prepared: ${getErrorMessage(error)}`,
      );
    });
    // The restored settings file must be one this release reads.
    await readFile(at(STAGED_PATHS.orchestratorSettings), 'utf-8')
      .then(readSettingsFile, (error: unknown) => {
        if (!isMissingFileError(error)) throw error;
      })
      .catch((error: unknown) => {
        throw new RestoreRefusedError(
          'preparer_failed',
          `The backed-up orchestrator settings could not be read: ${getErrorMessage(error)}`,
        );
      });

    request.onPhase?.('recording');
    const record: RestoreStagingRecord = {
      stagingDir,
      archive: {
        fileName: basename(request.archivePath),
        sizeBytes: (await stat(request.archivePath)).size,
      },
      stagedAt: new Date().toISOString(),
      manifest,
      web,
      orchestrator,
      stagedChecksums: await checksumTree(stagingDir, STAGED_PATHS.root),
    };
    await writeRestoreStaging(record);
    return {
      stagingDir,
      manifest,
      web,
      orchestrator,
      stagedChecksums: record.stagedChecksums,
    };
  }

  private webCli<T>(
    args: string[],
    schema: Parameters<typeof runWebRestoreCli<T>>[2],
    signal: AbortSignal,
  ) {
    return runWebRestoreCli(
      this.config.getOrThrow<string>('app.backups.webRestoreCli'),
      args,
      schema,
      signal,
    );
  }
}

async function refuseArchiveErrors<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof BackupArchiveError)
      throw new RestoreRefusedError(error.code, error.message, error.details);
    if (isMissingFileError(error))
      throw new RestoreRefusedError(
        'archive_invalid',
        'The backup file does not exist.',
      );
    throw error;
  }
}

async function openSecrets(
  reader: BackupArchiveReader,
  manifest: BackupManifest,
  passphrase: string | undefined,
) {
  // Checked against the manifest first, so damage is not mistaken for a wrong passphrase.
  const sealed = await refuseArchiveErrors(() =>
    reader.readVerifiedEntry(manifest, BACKUP_SECRETS_ENTRY, MAX_SECRETS_BYTES),
  );
  try {
    return await openBackupSecrets(sealed, passphrase, manifest.secrets);
  } catch (error) {
    if (error instanceof PassphraseRequiredError)
      throw new RestoreRefusedError('passphrase_required', error.message);
    if (error instanceof WrongPassphraseError)
      throw new RestoreRefusedError('wrong_passphrase', error.message);
    throw new RestoreRefusedError(
      'archive_invalid',
      `The backup's secrets cannot be read: ${getErrorMessage(error)}`,
    );
  }
}

/** Step 3; the offline restore checks again, since the host may have changed since staging. */
export function refuseEnvironmentKeys() {
  const set = ENVIRONMENT_KEY_VARIABLES.filter((name) =>
    process.env[name]?.trim(),
  );
  if (set.length)
    throw new RestoreRefusedError(
      'environment_keys',
      `This host sets ${set.join(' and ')} in its environment. A restore brings back the backup's own keys, which the environment would override. Remove ${set.length > 1 ? 'them' : 'it'} and restart before restoring.`,
      { variables: set },
    );
}

/** The staged files need their size plus room for the migrations. */
async function refuseWithoutSpace(
  stagingDir: string,
  manifest: BackupManifest,
) {
  const parent = dirname(stagingDir);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const neededBytes =
    manifest.entries
      .filter(({ name }) => stagedEntryPath(name))
      .reduce((total, { sizeBytes }) => total + sizeBytes, 0) *
      2 +
    SPACE_MARGIN_BYTES;
  const { bavail, bsize } = await statfs(parent);
  const freeBytes = bavail * bsize;
  if (freeBytes < neededBytes)
    throw new RestoreRefusedError(
      'insufficient_space',
      'There is not enough free space in the backups directory to stage this backup.',
      { neededBytes, freeBytes },
    );
}

async function writeSecrets(
  at: (path: string) => string,
  secrets: BackupSecretsPayload,
) {
  const write = async (
    path: string,
    content: Buffer | string,
    mode = 0o600,
  ) => {
    await mkdir(dirname(at(path)), { recursive: true, mode: 0o700 });
    await writeFile(at(path), content, { flag: 'wx', mode });
  };
  if (secrets.mfaKey) await write(STAGED_PATHS.webMfaKey, secrets.mfaKey);
  if (secrets.workflowKeyring)
    await write(STAGED_PATHS.workflowKeyring, secrets.workflowKeyring);
  for (const file of secrets.externalAdbKey ?? [])
    await write(
      posix.join(STAGED_PATHS.externalAdbKeys, file.name),
      Buffer.from(file.contentBase64, 'base64'),
      file.mode,
    );
}

const isFile = (path: string) =>
  stat(path).then(
    (info) => info.isFile(),
    () => false,
  );

/** SHA-256 of every regular file below `root`, keyed by its path relative to `base` with `/` separators. */
export async function checksumTree(base: string, root: string) {
  const checksums: Record<string, string> = {};
  const visit = async (directory: string) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile())
        checksums[relative(base, path).split(sep).join('/')] =
          await sha256File(path);
    }
  };
  await visit(join(base, root));
  return checksums;
}

async function sha256File(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path))
    hash.update(chunk as Buffer);
  return hash.digest('hex');
}
