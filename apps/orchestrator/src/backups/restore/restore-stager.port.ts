import type { BackupManifest } from '../archive/manifest';
import type { PreparedOrchestratorSummary } from './orchestrator-staged-preparer';

export const RESTORE_STAGER = Symbol('RESTORE_STAGER');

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
    passphrase: string;
    stagingDir: string;
    signal: AbortSignal;
    /** Recorded in the restored web audit event. */
    actorLabel?: string;
    onPhase?: (phase: string) => void;
  }): Promise<RestoreStagingResult>;
}

export type RestoreRefusalCode =
  | 'archive_invalid'
  | 'unknown_format'
  | 'checksum_mismatch'
  | 'wrong_passphrase'
  | 'environment_keys'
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
