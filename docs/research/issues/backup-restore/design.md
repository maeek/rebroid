# Backup and restore: implementation design

Shared contracts for every ticket in `issues/`. The spec (`spec.md`) is the source of truth for behaviour; this file pins the names, paths and interfaces that tickets built in parallel must agree on. If you must deviate, keep it small, write it under `## Comments` in your ticket, and keep exported names stable.

Integration branch: `worktree-agent-a04492afbce9e08cc` in `/Users/maek/Projects/rebroid/.claude/worktrees/agent-a04492afbce9e08cc`.

## Host facts

- Node 26 (runs `.ts` files with type stripping), pnpm via Corepack, `rtk` prefix for shell commands when installed.
- No Docker CLI. Podman is installed at `/opt/podman/bin/podman` with a running machine (`podman ps` works, no containers). Real-container tests may use `CONTAINER_ENGINE=podman`. Never touch another Rebroid deployment, never remove volumes/images/containers you did not create in your own test, never reconfigure the engine.
- The orchestrator runs as root in the `rebroid` container; web runs as user `rebroid` (uid/gid 10001) and cannot read orchestrator state. Web reaches the orchestrator over loopback with the shared secret.

## Paths and configuration

Orchestrator config (`apps/orchestrator/src/config`), section `app.backups`:

| Key | Env | Default |
| --- | --- | --- |
| `dir` | `BACKUPS_DIR` | `./data/backups` (dev); orchestrator `docker-entrypoint.sh` exports `/app/backups` |
| `externalAdbKeysDir` | `EXTERNAL_ADB_KEYS_DIR` | empty = unavailable; the entrypoint exports `/app/external-adb-keys` when that directory exists (Compose mounts the `external-adb-keys` volume there) |
| `helperImage` | `BACKUP_HELPER_IMAGE` | empty = resolve the orchestrator's own image by inspecting its container (as the volume size helper does) |
| `webRestoreCli` | `WEB_RESTORE_CLI` | dev: `resolve('../web/src/server/persistence/restore/cli.ts')`; image: `/opt/rebroid/web-restore/src/server/persistence/restore/cli.ts` |

`REBROID_VERSION`: release version string, set in the image from a build arg (`deploy/app/Dockerfile` `ARG REBROID_VERSION=dev` + `ENV`, `deploy/docker-bake.hcl` passes the tag). Fallback `dev`.

Inside `BACKUPS_DIR` (root-owned, mode 0700; backup files 0600):

- `rebroid-backup-<YYYYMMDDTHHMMSSZ>.zip` finished backups; `<name>.partial` while being written or uploaded.
- `.uploads/` temporary uploads.
- `.restore/preflights/<preflightId>/` preflight staging (see Restore).
- `restore-pending.json` marker; `restore-result.json` last restore result.
- `pre-restore-<YYYYMMDDTHHMMSSZ>/` replaced state kept after a restore.

Backup file names are validated with `/^rebroid-backup-\d{8}T\d{6}Z(-\d+)?\.zip$/` wherever a name arrives from outside. Uploaded files are renamed to that pattern (keep the upload's name if it already matches and is free, otherwise use the upload time plus a `-N` suffix if needed).

## Archive format (formatVersion 1)

Zip64, written by our own streaming writer (`apps/orchestrator/src/backups/archive`), read with `yauzl`.

| Entry | Compression |
| --- | --- |
| `web/web.sqlite` | deflate |
| `web/device-icons/<file>` | deflate |
| `orchestrator/orchestrator.sqlite` | deflate |
| `orchestrator/orchestrator-settings.json` (only if the file exists) | deflate |
| `orchestrator/runtime-snapshots/<relative path>` | deflate |
| `secrets.sealed` | store |
| `apks/<sha256>.apk` | store |
| `volumes/<index>.tar.zst` | store |
| `manifest.json` (written last) | deflate |

Manifest v1 (`backups/archive/manifest.ts` owns the type and the reader registry `{ 1: readV1 }`):

```ts
interface BackupManifestV1 {
  format: 'rebroid-backup'
  formatVersion: 1
  rebroidVersion: string
  createdAt: string // ISO
  web: { schemaVersion: number }
  orchestrator: { migrations: string[] } // names from the TypeORM `migrations` table, in order
  options: BackupOptions // never the passphrase
  secrets: {
    entry: 'secrets.sealed'
    contents: Array<'workflowKeyring' | 'mfaKey' | 'externalAdbKey'>
    kdf: { name: 'scrypt'; N: number; r: number; p: number; salt: string /* base64 */ }
    cipher: 'aes-256-gcm'
  }
  entries: Array<{ name: string; sha256: string; sizeBytes: number; compression: 'deflate' | 'store' }> // every entry except manifest.json
  apks: Array<{ sha256: string; entry: string; sizeBytes: number }>
  volumes: Array<{
    entry: string
    applicationId: string
    applicationName: string
    profiles: string[] // persistent profile names this volume serves ('default' for the default profile)
    sizeBytes: number  // entry size in the zip
  }>
  skippedDevices: Array<{ applicationId: string; name: string; reason: BackupSkipReason; message: string }>
}
type BackupSkipReason = 'running' | 'busy' | 'stop_failed' | 'volume_missing'
```

`readBackupManifest(json)` returns the current in-memory type `BackupManifest` (today identical to v1) and rejects unknown `format`/`formatVersion` with a typed error. `checkBackupCompatibility(manifest, { webSchemaVersion, orchestratorMigrations })` returns `{ ok: true } | { ok: false, reason: 'web_schema_newer' | 'orchestrator_migration_unknown', requiredVersion: manifest.rebroidVersion, detail: string }`.

Volume entries are identified by application ID plus profile names, never by Docker volume name. Profiles sharing a volume are stored once.

### Secrets entry

`secrets.sealed` = AES-256-GCM over a JSON payload, key from scrypt (N=2^17, r=8, p=1, maxmem 256 MiB, 16-byte random salt, recorded in the manifest). Layout: `iv(12) || tag(16) || ciphertext`. Payload:

```ts
interface BackupSecretsPayload {
  workflowKeyring?: string // contents of the keyring file (comma-separated hex keys)
  mfaKey?: string          // web's MFA_ENCRYPTION_KEY value
  externalAdbKey?: Array<{ name: string; contentBase64: string; mode: number }> // files of the broker key dir
}
```

`openBackupSecrets(sealed, passphrase, kdf)` throws `WrongPassphraseError` on auth-tag failure and never returns partial data. Passphrases must be at least 12 characters (validated in the orchestrator API and the web form).

### Volume exclusion policy

`backups/archive/volume-exclusions.ts`: `volumeExclusions({ skipUserFiles }): string[]` returns GNU tar exclude patterns relative to the volume root (the device's `/data`), each starting with `./`. The helper runs tar with `--anchored --no-wildcards-match-slash --wildcards` so `*` never crosses `/`.

## Backup options

```ts
interface BackupOptions {
  includeDeviceData: boolean      // default false
  skipUserFiles: boolean          // default true; ignored unless includeDeviceData
  profiles: 'all' | 'active'      // default 'all'
  deviceIds: string[] | null      // null = every managed device
  runningDevices: 'stop' | 'skip' // default 'skip'
  includeApks: boolean            // default true
  includeExternalAdbKey: boolean  // default false
}
```

## Docker: volume archive helper (`DOCKER_VOLUME_ARCHIVE`)

`apps/orchestrator/src/docker/contracts/docker-volume-archive.port.ts`, implemented in `docker/volumes/services/docker-volume-archive.service.ts`, exported by `DockerVolumesModule`.

```ts
export const DOCKER_VOLUME_ARCHIVE = Symbol('DOCKER_VOLUME_ARCHIVE')
export interface DockerVolumeArchivePort {
  /** False when no helper image can be resolved (not in a container and BACKUP_HELPER_IMAGE unset). */
  helperAvailable(): Promise<boolean>
  /** Streams `tar | zstd` of the volume (read-only mount, CAP_DAC_READ_SEARCH only). The helper is removed after consume settles. */
  exportVolume(request: { volumeName: string; excludes: readonly string[]; signal: AbortSignal; consume: (archive: Readable, signal: AbortSignal) => Promise<void> }): Promise<void>
  /** Extracts a tar.zst stream into an existing volume (read-write mount; CHOWN FOWNER DAC_OVERRIDE MKNOD SETFCAP). */
  importVolume(request: { volumeName: string; source: Readable; signal: AbortSignal }): Promise<void>
  /** Copies one volume into another, keeping numeric ownership, modes, xattrs and ACLs. */
  copyVolume(request: { sourceVolume: string; targetVolume: string; signal: AbortSignal }): Promise<void>
  /** Deletes every file in the volume and keeps the volume. */
  emptyVolume(request: { volumeName: string; signal: AbortSignal }): Promise<void>
  /** Free bytes on the filesystem that holds Docker volumes, or null when it cannot be measured. */
  volumeFilesystemFreeBytes(signal?: AbortSignal): Promise<number | null>
  listVolumes(): Promise<Array<{ name: string; labels: Record<string, string> }>>
  volumeExists(name: string): Promise<boolean>
  /** Creates a device volume with the same labels device starts use. */
  createDeviceVolume(request: { applicationId: string; volumeName: string; profileName: string | null }): Promise<void>
  /** Creates a non-device volume (pre-restore copies) labelled com.rebroid.managed=true, com.rebroid.component=<component>, the resource prefix and the given labels. */
  createVolume(request: { name: string; component: string; labels?: Record<string, string> }): Promise<void>
  removeVolume(name: string): Promise<void>
}
```

Helper rules follow the GApps worker and the volume size helper (`docker/volumes/services/docker-volume-size-measurement.service.ts`): no secrets, no Docker socket, `NetworkMode: none`, `no-new-privileges`, cap-drop ALL plus only the listed capabilities, labelled `com.rebroid.component=volume-archive-helper` plus the resource prefix, removed in `finally`, operation slot held through cancellation and cleanup (`engine.longOperation(..., { waitForCleanup: true })`), the volume's mutation lock held (`dockerResource.volume(name)`). The app image ships GNU `tar` and `zstd`.

## Instance admission (`INSTANCE_ADMISSION`)

`apps/orchestrator/src/instance-admission/` — global Nest module.

```ts
export const INSTANCE_ADMISSION = Symbol('INSTANCE_ADMISSION')
export type AdmissionWork = 'device_start' | 'device_change' | 'workflow_run' | 'upload' | 'backup'
export interface InstanceAdmissionPort {
  readonly state: 'open' | 'closed'
  /** Throws ConflictException(errorBody('restore_in_progress', ..., { retryable: true })) when closed. */
  assertOpen(work: AdmissionWork): void
  /** Admits the operation (assertOpen) and tracks it until it settles. */
  admit<T>(work: AdmissionWork, operation: () => Promise<T>): Promise<T>
  /** Closes admission and waits for admitted operations to settle, up to timeoutMs (then throws and stays closed; the caller reopens). */
  close(options?: { timeoutMs?: number }): Promise<void>
  reopen(): void
}
```

Device Stop is never gated: the restore itself stops devices through the normal Stop path.

## Android apps capability for backups (`ANDROID_APPS_BACKUP`)

`apps/orchestrator/src/android-apps/contracts/android-apps-backup.port.ts`, implemented inside `android-apps` and exported by `AndroidAppsModule`.

```ts
export const ANDROID_APPS_BACKUP = Symbol('ANDROID_APPS_BACKUP')
export interface BackupDeviceVolume { volumeName: string; profiles: string[]; active: boolean }
export interface BackupDevice {
  id: string; name: string; ownerUserId: string | null
  status: AndroidApplicationStatus; lifecycleStage: AndroidApplicationLifecycleStage
  containerImage: string
  persistentVolumes: BackupDeviceVolume[] // persistent profiles only, deduplicated by volume
}
export interface AndroidAppsBackupPort {
  listDevices(): Promise<BackupDevice[]>
  /** Normal Stop path (drains admitted work), then waits until the device is stopped or the signal aborts. */
  stopAndWait(id: string, signal: AbortSignal): Promise<void>
  /** Holds a 'backup' lifecycle reservation while operation runs; starts are refused meanwhile. Refuses a device that is not stopped. */
  withBackupReservation<T>(id: string, operation: () => Promise<T>): Promise<T>
  start(id: string): Promise<void>
}
```

A `backup` lifecycle job kind is added; recovery after a restart discards leftover `backup` reservations.

## Orchestrator schema and migrations

- `apps/orchestrator/src/database/migrations/index.ts` exports `orchestratorMigrations` (ordered classes) used by `DatabaseModule` and by the staged preparer; `knownOrchestratorMigrationNames()` returns their `name`s.
- Migration `1800000010000-add-backup-jobs.ts` creates:

```sql
CREATE TABLE backup_jobs (
  id varchar PRIMARY KEY NOT NULL,
  ownerUserId text NOT NULL,
  ownerLabel text NOT NULL,
  optionsJson text NOT NULL,
  status varchar NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  phase varchar NOT NULL DEFAULT 'awaiting_web_snapshot',
  bytesWritten integer NOT NULL DEFAULT 0,
  estimatedBytes integer,
  fileName text,
  error text,
  stoppedDeviceIdsJson text NOT NULL DEFAULT '[]',
  skippedDevicesJson text NOT NULL DEFAULT '[]',
  createdAt datetime NOT NULL DEFAULT (datetime('now')),
  startedAt datetime,
  completedAt datetime,
  updatedAt datetime NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX backup_jobs_created_idx ON backup_jobs(createdAt);
```

  Phases: `awaiting_web_snapshot`, `preparing`, `stopping_devices`, `databases`, `apks`, `volumes`, `finalizing`, `starting_devices`, `done`.
- No device columns are added. "Needs a rebuild" uses `status='stopped'` plus `failure.code='runtime_image_missing'` (new `ApplicationFailureCode`) and a status message. "Needs reattach" uses the external device's `connection` with `state: 'disconnected'`, `failure: 'verification_required'`, cleared attempt/attachment.
- Old-release fixtures: `apps/orchestrator/test/fixtures/releases/<label>/orchestrator.sqlite` and `apps/web/test/fixtures/releases/<label>/web.sqlite`, label `v0.8.0` for the baseline generated from today's schema before any new migration (the first release that ships backups). Each holds representative rows. Generator scripts live next to the fixtures and are documented in CONTRIBUTING.md. Add `*.sqlite binary` to `.gitattributes`.

## Web database

- `apps/web/src/server/persistence/migrations/` holds an ordered runner over a minimal driver interface (works with `better-sqlite3` at runtime and `node:sqlite` in the restore CLI). Files under `persistence/migrations/` and `persistence/restore/`, and `persistence/schema.ts`, import each other with relative `.ts` extensions and import nothing else (no `@/`, no `server-only`, no npm packages), so Node can run them directly.
- `migrateWebDatabase(db)` steps `user_version` forward; 0 + empty creates the fresh schema; a newer version is refused.
- Web restore CLI `apps/web/src/server/persistence/restore/cli.ts`: `node <cli> <command>` prints one JSON object on stdout, exits non-zero with a message on stderr:
  - `supported-version` → `{ "webSchemaVersion": number }`
  - `prepare <stagedDbPath> --backup-file <name> --backup-created-at <iso> [--actor-label <label>]` → `{ "schemaVersionBefore": n, "schemaVersionAfter": n, "apiTokenCount": n, "userCount": n }`. Runs migrations, bumps the auth epoch, clears `login_rate_limits`, `mfa_setup_tokens`, `web_maintenance_jobs`, `account_sessions`, keeps API tokens, appends audit event `backup.restored`.
  - `inspect <dbPath>` → `{ "schemaVersion": n, "userCount": n }`

## Web snapshot handoff

Two-step create: web calls `POST /api/v1/backups/jobs` (options, passphrase, requester), gets a job in phase `awaiting_web_snapshot`, makes an online snapshot (`better-sqlite3` `backup()` into a temp file under its data dir) and uploads it with `PUT /api/v1/backups/jobs/:id/web-snapshot` (multipart: file field `database`; file fields `icons` with the icon file name as filename; text fields `mfaKey` and `webSchemaVersion`). The orchestrator fails a job whose snapshot does not arrive within 10 minutes.

## Orchestrator HTTP API (shared secret, under `/api/v1`)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/backups/estimate` | body `BackupOptions` → `{ estimatedBytes, freeBytes, fits, devices: [{ id, name, status, included, sizeBytes, measuredAt }] }` |
| POST | `/backups/jobs` | `{ options, passphrase, requestedBy: { userId, label } }` → job; 409 when a backup/restore is active; 507 (`insufficient_space`) when it will not fit |
| PUT | `/backups/jobs/:id/web-snapshot` | multipart as above |
| GET | `/backups/jobs`, `/backups/jobs/:id` | job: `{ id, status, phase, bytesWritten, estimatedBytes, fileName, error, options, skippedDevices, stoppedDeviceIds, createdAt, startedAt, completedAt, ownerLabel }` |
| POST | `/backups/jobs/:id/cancel` | |
| GET | `/backups/files` | `[{ fileName, sizeBytes, modifiedAt, manifest: { rebroidVersion, createdAt, options, deviceCount, volumeCount, apkCount, skippedDevices } \| null }]` |
| DELETE | `/backups/files/:fileName` | |
| POST | `/backups/restore/preflights` | `{ fileName, passphrase }` → `{ id, status: 'running' }` |
| GET | `/backups/restore/preflights/:id` | `{ id, status: 'running'\|'passed'\|'failed', error?, report? }` |
| POST | `/backups/restore` | `{ preflightId, keepCurrentDeviceData, entryPoint: 'console'\|'setup', requestedBy }` → 202 `{ state: 'quiescing' }` |
| GET | `/backups/restore/status` | `{ state: 'idle'\|'preflight'\|'quiescing'\|'restarting', blockedBy? }` |
| GET | `/backups/restore/result` | last result or 404 |
| POST | `/backups/restore/result/dismiss` | |
| GET | `/backups/restore/setup-eligibility` | `{ empty: boolean, reasons: string[] }` (no devices, external devices or workflows) |

Browser transfers go through the edge directly to the orchestrator (not `/api/v1`, which the edge blocks), authorized by a callback to web, like the Docker terminal (`docker-maintenance/containers/services/docker-terminal-authorization.service.ts`, `apps/web/src/app/api/internal/docker-terminal/authorize/route.ts`):

- `GET /backups/transfer/files/:fileName` (Range, `Accept-Ranges: bytes`, `Content-Disposition: attachment`)
- `POST /backups/transfer/upload?purpose=console|setup` raw body (`application/octet-stream`), requires header `X-Rebroid-Backup-Upload: 1`, optional header `X-Rebroid-Backup-Name` (original file name)

The orchestrator calls web `GET {WEB_INTERNAL_URL}/api/internal/backups/authorize?operation=download|upload|setup-upload&file=<name>` with the browser's `Cookie` and the internal secret. Web answers 200 `{ userId, label }` for a platform administrator (`getCurrentUser()`), or for `setup-upload` the initial administrator in the forced-password-change flow (`getAuthenticatedUser()`) while web holds only that user; web writes the audit event (`backup.downloaded` once per download request with no Range or a Range starting at 0; `backup.uploaded`). For `setup-upload` the orchestrator also checks its own setup eligibility.

## Restore

### Staging (steps 1–6), shared by preflight and the command line

`apps/orchestrator/src/backups/restore/restore-stager.ts`:

```ts
export const RESTORE_STAGER = Symbol('RESTORE_STAGER')
export interface RestoreStagingResult {
  stagingDir: string
  manifest: BackupManifest
  web: { schemaVersionBefore: number; schemaVersionAfter: number; apiTokenCount: number; userCount: number }
  orchestrator: PreparedOrchestratorSummary // from the staged preparer
  stagedChecksums: Record<string, string>    // relative path in stagingDir -> sha256
}
export interface RestoreStagerPort {
  stage(request: { archivePath: string; passphrase: string; stagingDir: string; signal: AbortSignal; onPhase?: (phase: string) => void }): Promise<RestoreStagingResult>
}
export class RestoreRefusedError extends Error {
  constructor(
    readonly code: 'archive_invalid' | 'unknown_format' | 'checksum_mismatch' | 'wrong_passphrase' | 'environment_keys' | 'backup_newer' | 'insufficient_space' | 'preparer_failed',
    message: string,
    readonly details?: Record<string, unknown>,
  ) { super(message) }
}
```

Staging dir layout: `staged/web/web.sqlite`, `staged/web/device-icons/`, `staged/web/mfa-encryption-key`, `staged/orchestrator/orchestrator.sqlite`, `staged/orchestrator/orchestrator-settings.json`, `staged/orchestrator/runtime-snapshots/`, `staged/secrets/workflow-input-keys`, `staged/secrets/external-adb-keys/<files>`, plus `staging.json` (`{ archive, stagedAt, manifest, web, orchestrator, stagedChecksums }`). Mode 0700. Volumes and APKs stay in the zip until the offline restore.

Step 3 refuses when `WORKFLOW_INPUT_ENCRYPTION_KEYS` or `MFA_ENCRYPTION_KEY` is set in the orchestrator's (operator's) environment.

### Orchestrator staged preparer

`apps/orchestrator/src/backups/restore/orchestrator-staged-preparer.ts`: `prepareStagedOrchestratorDatabase(path, { resourcePrefix, imageExists: (ref: string) => boolean | Promise<boolean> }) => Promise<PreparedOrchestratorSummary>` (standalone TypeORM `DataSource` on the file, `orchestratorMigrations`, raw SQL fixups). Summary:

```ts
interface PreparedOrchestratorSummary {
  appliedMigrations: string[]
  devices: Array<{ id: string; name: string; ownerUserId: string | null; containerImage: string; volumes: Array<{ volumeName: string; profiles: string[] }>; imageMissing: boolean }>
  externalDevices: Array<{ id: string; name: string }>
  interruptedRuns: number
}
```

It also rewrites `containerName`, `networkName`, `volumeName` (and therefore every profile volume name) to the current resource prefix with ID-based names (`android-apps/common/utils/runtime-resource-names.ts`), and clears host-local state (`docker_volume_sizes`, `container_image_runtime_metadata`, active image build/pull jobs, `backup_jobs`).

### Offline coordinator and the `restore` role

`apps/orchestrator/src/backups/restore/restore-coordinator.ts` (steps 7–11 + rollback; depends on `DockerVolumeArchivePort` and a filesystem layout config; testable with fakes) and `restore-main.ts` (CLI compiled to `dist/src/backups/restore/restore-main.js`). `rebroid-app restore …` runs it with the orchestrator entrypoint's environment:

- `rebroid-app restore --file <path or name in BACKUPS_DIR> [--passphrase-file <f>] [--discard-current-device-data]` (stack stopped; passphrase from the file or stdin; runs steps 1–11).
- `rebroid-app restore --pending` (supervisor; reads `restore-pending.json`, reuses the preflight's staging dir, re-checks `stagedChecksums`, runs 7–11, removes the marker on success and on rollback).

Marker `restore-pending.json`: `{ preflightId, fileName, keepCurrentDeviceData, entryPoint: 'console'|'setup', requestedBy: { userId, label } | null, requestedAt }`.

Result `restore-result.json`:

```ts
interface RestoreResult {
  id: string
  status: 'succeeded' | 'rolled_back' | 'failed'
  entryPoint: 'console' | 'setup' | 'cli'
  requestedBy: { userId: string; label: string } | null
  startedAt: string; completedAt: string
  backup: { fileName: string; createdAt: string; rebroidVersion: string }
  preRestoreFolder: string | null
  preRestoreVolumes: string[]
  deviceDataRollbackAvailable: boolean
  warnings: {
    apiTokens: number
    skippedDevices: BackupManifest['skippedDevices']
    imagesToRebuild: Array<{ deviceId: string; name: string; image: string }>
    reattachDevices: Array<{ deviceId: string; name: string }>
    untrackedVolumes: string[]
  }
  error?: string
  dismissedAt?: string
}
```

The types `RestoreResult`, `RestorePendingMarker` and their read/write helpers live in `apps/orchestrator/src/backups/restore/restore-files.ts` (owned by ticket 10; ticket 09 imports them).

### Supervisor

`deploy/app/supervisor.mjs` checks `${BACKUPS_DIR:-/app/backups}/restore-pending.json` before starting roles and runs `rebroid-app restore --pending` first; the roles start whatever its result. It sets `REBROID_SUPERVISOR_PID` for its children. `SIGUSR2` asks it to restart: it stops every role, waits, and repeats its start sequence in place (marker check included). The orchestrator signals that PID after writing the marker; without `REBROID_SUPERVISOR_PID` an in-place restore is refused (`restore_requires_supervisor`).

## Audit events (web `audit_events`)

Category `backup`. Actions: `backup.created`, `backup.cancelled`, `backup.downloaded`, `backup.uploaded`, `backup.deleted`, `backup.restore.requested` (written by web before the restart), `backup.restored` (appended to the restored database by the web preparer).

## Web UI

- Route `/platform/backups`, navigation item **Backups** in the Administration → Server group, platform administrators only. Full-width settings layout, standard `Notice`, a grid that hugs its rows, no state grouping (see `/Users/maek/.claude/projects/-Users-maek-Projects-rebroid/memory/*.md`). Firefox-safe CSS.
- Browser requests use BFF routes under `/api/bff/backups/...` that call `getCurrentUser()` and require `isPlatformAdmin`; downloads and uploads use the edge transfer routes above.
- Progress: the page polls the job through the BFF (like image builds) while a job is active.
