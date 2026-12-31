import type { BackupArchiveError } from '../archive/backup-archive-error';
import type { BackupManifest } from '../archive/manifest';
import type { PreparedOrchestratorSummary } from './orchestrator-staged-preparer';

export const RESTORE_STAGER = Symbol('RESTORE_STAGER');

/** Staging steps in order; `verifying` reads every archive entry and takes the longest. */
export const RESTORE_STAGING_PHASES = [
  'opening_secrets',
  'checking_compatibility',
  'verifying',
  'preparing_web',
  'preparing_orchestrator',
  'recording',
] as const;
export type RestoreStagingPhase = (typeof RESTORE_STAGING_PHASES)[number];

/** What the web restore CLI reported after preparing the staged web database. */
export interface StagedWebSummary {
  schemaVersionBefore: number;
  schemaVersionAfter: number;
  apiTokenCount: number;
  userCount: number;
}

/** Steps 1–6 of a restore, recorded in `<stagingDir>/staging.json`. */
export interface RestoreStagingResult {
  stagingDir: string;
  manifest: BackupManifest;
  web: StagedWebSummary;
  orchestrator: PreparedOrchestratorSummary;
  /** The GPU of the backed-up Android settings, when this server does not have it. */
  missingRenderDevice?: string;
  /** Relative path inside stagingDir to its SHA-256, for every staged file. */
  stagedChecksums: Record<string, string>;
}

export interface RestoreStagerPort {
  /**
   * Validates the archive, opens its secrets, checks the environment and
   * schema compatibility, extracts the databases and files into stagingDir
   * and prepares them. Leaves the current state untouched. stagingDir must
   * not exist yet; it is created with mode 0700 and removed again when
   * staging fails.
   */
  stage(request: {
    archivePath: string;
    /** Needed only when the backup or its keys are encrypted. */
    passphrase?: string;
    stagingDir: string;
    signal: AbortSignal;
    /** Recorded in the restored web audit event. */
    actorLabel?: string;
    onPhase?: (phase: RestoreStagingPhase) => void;
    /** Called as archive entries are checked; totalBytes is every entry's uncompressed size. */
    onProgress?: (progress: RestoreStagingProgress) => void;
  }): Promise<RestoreStagingResult>;
}

export interface RestoreStagingProgress {
  bytesVerified: number;
  totalBytes: number;
}

export type RestoreRefusalCode =
  | 'archive_invalid'
  | 'unknown_format'
  | 'checksum_mismatch'
  | 'wrong_passphrase'
  | 'passphrase_required'
  | 'environment_keys'
  | 'keyring_mismatch'
  | 'backup_newer'
  | 'insufficient_space'
  | 'preparer_failed';

/** A restore that cannot go ahead; nothing was changed. */
export class RestoreRefusedError extends Error {
  constructor(
    readonly code: RestoreRefusalCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'RestoreRefusedError';
  }
}

/** A backup in a newer format is refused like one with newer databases. */
export const refusedArchive = ({
  code,
  message,
  details,
}: BackupArchiveError) =>
  new RestoreRefusedError(
    code === 'format_newer' ? 'backup_newer' : code,
    message,
    details,
  );
