# Backup and restore

Status: ready-for-agent

## Problem Statement

An operator running Rebroid has no supported way to back up an instance or move it to another host. The operations guide only says to stop the stack and copy Docker volumes by hand. That copy:

- misses the per-device profile volumes, which hold the actual Android app data;
- can't leave out bulky user files;
- produces something a newer Rebroid can't be relied on to read once the database schemas have changed.

If a host dies, or the operator wants to move to new hardware, they lose:

- their devices and the apps installed on them;
- workflows and run history;
- accounts and API tokens;
- the keys that decrypt workflow secrets and MFA.

## Solution

An administrator opens **Administration → Backups** and creates a backup. A dialog asks what to include:

- **Device data**, with a nested **Skip user files** option that leaves out Downloads, photos and other media while keeping each app's internal data;
- what to do with running devices;
- whether to include uploaded APKs and the external ADB key;
- a passphrase.

A background job writes a zip to a backups directory on the host. The page shows the job's progress. The finished backup can be downloaded, or copied from the host.

To restore, an administrator does one of three things:

- on a running instance, opens **Administration → Backups**, picks a backup from the list or uploads one, and chooses **Restore**;
- on a fresh install, signs in as the initial administrator and chooses **Restore from backup**;
- if the console is unavailable, runs a restore command against a stopped stack.

Restoring a running instance first checks the backup while everything keeps working: the archive, the passphrase, schema compatibility, a dry-run migration and the disk space needed. If the check passes and the administrator confirms, Rebroid stops its devices, restarts, applies the restore before the console comes back, and signs everyone out. The console waits on a "Restoring" screen and returns to sign-in when the restore is done. The result is shown to administrators afterwards.

A restore validates the archive, migrates the backed-up databases to the current schema with the normal migrations, resets state that only made sense on the old host, and only then replaces the current state. It keeps the replaced state so it can roll back if something fails. Any newer Rebroid can restore a backup made by an older one. An older Rebroid refuses a newer backup and says which version to update to.

## User Stories

### Creating a backup

1. As an administrator, I want to create a backup from the console, so that I don't have to stop the stack and copy Docker volumes by hand.
2. As an administrator, I want the backup to include the web and orchestrator databases, so that accounts, devices, workflows, run history and settings come back after a restore.
3. As an administrator, I want the backup to include the workflow keyring and the MFA key, so that encrypted workflow inputs, webhook URLs and MFA still work after a restore.
4. As an administrator, I want to choose whether to include device data, so that I can make a small configuration-only backup or a complete one.
5. As an administrator, I want to skip user files when including device data, so that Downloads, photos, videos and music don't bloat the backup while app data is kept.
6. As an administrator, I want app data stored under Android/data, Android/obb and Android/media to be kept even when I skip user files, so that games and apps that store data there still work after a restore.
7. As an administrator, I want caches and other regenerated data left out of every backup, so that backups stay as small as possible.
8. As an administrator, I want to choose between backing up all saved profiles of a device or only its active profile, so that I control the size of the backup.
9. As an administrator, I want to pick which devices to include, so that I can leave out disposable test devices.
10. As an administrator, I want to choose whether running devices are stopped for the backup and started again afterwards, or skipped, so that I don't get a corrupt copy of a running device.
11. As an administrator, I want work already admitted to a device to finish before it is stopped for a backup, so that a running workflow is not cut off mid-step.
12. As an administrator, I want devices in the backup to be blocked from starting while their data is copied, so that someone else can't start one mid-copy.
13. As an administrator, I want skipped devices listed in the backup result with the reason, so that I know what the backup doesn't contain.
14. As an administrator, I want to choose whether uploaded APKs are included, so that the app library and reinstall flows work after a restore.
15. As an administrator, I want to choose whether the external ADB key is included, so that phones I already authorized don't ask again after a restore.
16. As an administrator, I want to see an estimated backup size and the free space on the backups directory before starting, so that I don't start a backup that can't finish.
17. As an administrator, I want a backup that won't fit to be refused before it starts, so that it doesn't fill the disk.
18. As an administrator, I want to set a passphrase for the backup, so that the secrets inside it are protected if the file leaks.
19. As an administrator, I want to be told that the backup file contains sensitive data even with a passphrase, so that I store it carefully.
20. As an administrator, I want to see a backup's progress while it runs, so that I know it is working and roughly how long it will take.
21. As an administrator, I want to cancel a running backup, so that I can stop it when I picked the wrong options.
22. As an administrator, I want a cancelled or failed backup to leave no partial file, so that I don't mistake it for a good one later.
23. As an administrator, I want devices stopped for a backup to start again when the backup finishes, fails or is cancelled, so that the backup doesn't leave my devices down.
24. As an administrator, I want to download a finished backup, and resume the download if it is interrupted, so that large backups can be moved off the host.
25. As an operator, I want backups written to a directory I can reach on the host, so that I can copy them with my own tools instead of downloading through the browser.
26. As an operator, I want to choose where backups are stored, so that I can put them on a separate disk.
27. As an administrator, I want to see the list of existing backups with their date, size, options and the Rebroid version that made them, so that I can choose which one to keep.
28. As an administrator, I want to delete old backups from the console, so that I can free disk space.
29. As an auditor, I want creating, downloading, deleting and restoring backups recorded in the audit log, so that I can see who handled backup data.
30. As a non-administrator, I want backup controls hidden from me, so that I cannot export data I don't own.
31. As an administrator, I want an existing backup to keep working while I keep using Rebroid, so that I don't have to take the instance down to back it up when device data isn't included.

### Restoring

32. As an operator, I want to restore a backup from the command line with the stack stopped, so that I can recover a host without a working console.
33. As an administrator, I want to restore a backup on a running instance from the console, so that I can roll back to a backup without shell access to the host.
34. As an administrator, I want to restore a backup already in the backups directory without uploading it again, so that restoring a large backup doesn't depend on my connection.
35. As an administrator, I want to upload a backup from my computer to restore it, so that I can restore a backup made on another host.
36. As an administrator, I want the backup checked while Rebroid keeps running, before anything stops, so that a bad backup, a wrong passphrase or a missing migration costs no downtime.
37. As an administrator, I want to see what the restore will change before confirming: the backup's date and version, the devices it contains, devices on this instance that aren't in it, running devices that will be stopped, and the disk space needed, so that I know what I'm replacing.
38. As an administrator, I want to re-enter my password and type a confirmation before a restore starts, so that a restore can't be started by accident or from a stolen session.
39. As an administrator, I want running devices drained and stopped before the restore, so that no device writes to its data while it is replaced.
40. As an administrator, I want my current device data kept aside when a restore replaces it, so that a failed or regretted restore can be undone.
41. As an administrator, I want to choose not to keep current device data when there isn't enough space, knowing the restore then can't be undone for device data, so that a restore is still possible on a full disk.
42. As an administrator, I want the console to show a Restoring screen while Rebroid restarts and send me to sign-in when it's back, so that I know what's happening during the downtime.
43. As an administrator, I want the restore result shown after I sign in again, whether it succeeded or was rolled back, so that I know which state I'm looking at.
44. As a user who isn't the administrator restoring, I want to be told that Rebroid is restoring and will sign me out, so that I don't lose work without warning.
45. As an administrator, I want only one restore or backup running at a time, so that they can't interfere with each other.
46. As an operator setting up a new host, I want to restore a backup from the setup screen after signing in with the initial administrator password, so that I can move an instance without using a shell.
47. As an operator, I want the setup-screen restore offered only while the instance is still empty, so that nobody can overwrite a running instance from the setup screen.
48. As an operator, I want to restore a backup made by an older Rebroid on a newer one, so that I can update and move hosts in any order.
49. As an operator, I want a backup made by a newer Rebroid to be refused with the version I need to update to, so that I don't end up with a half-restored instance.
50. As an operator, I want the archive and every file in it checked before anything is changed, so that a damaged backup doesn't destroy my current state.
51. As an operator, I want a wrong passphrase reported before anything is changed, so that I can retry.
52. As an operator, I want the current state kept until the restored state has been validated, and rolled back if the restore fails, so that a failed restore leaves me where I started.
53. As an operator, I want the replaced state kept in a dated folder after a successful restore, so that I can still get back to it manually.
54. As an operator, I want device data restored with the original file ownership, permissions and attributes, so that Android apps start normally after a restore.
55. As an operator, I want device volumes recreated under my current resource prefix, so that I can restore onto a host configured differently from the original.
56. As an operator, I want existing volumes the restored instance doesn't track left in place and listed, so that a restore never deletes data it doesn't know about.
57. As an operator, I want every restored device to start stopped, so that nothing runs before I check the result.
58. As an operator, I want workflow runs that were active when the backup was made marked as interrupted, with their history kept, so that run history stays accurate.
59. As an operator, I want devices whose runtime image doesn't exist on the new host to show that they need a rebuild, so that I know what to do next.
60. As an operator, I want external devices kept but marked as needing to be attached again, so that I don't lose their configuration.
61. As an operator, I want every session from the backup signed out after a restore, so that old sessions can't be reused.
62. As an operator, I want to be warned that API tokens revoked after the backup was made are valid again, so that I can revoke them.
63. As an operator, I want the restore stopped with an explanation if this host sets its own workflow or MFA keys in the environment, so that the restore doesn't overwrite keys I manage myself.
64. As an operator, I want a summary after the restore listing skipped devices, images to rebuild, untracked volumes and token warnings, so that I know what still needs attention.
65. As an operator, I want an audit event recording the restore, so that the restored audit log shows when it was restored.

### Upgrades and maintenance

66. As a maintainer, I want the web database to upgrade through ordered migrations, so that both in-place updates and restores of older backups work.
67. As a maintainer, I want a test that fails when an old backup's database can no longer be migrated, so that forward compatibility doesn't silently break.
68. As a maintainer, I want each manifest format version to keep its reader, so that old backups stay readable after the format changes.
69. As an operator, I want the update guide to suggest taking a backup first, so that I can roll back a bad update.

## Implementation Decisions

### Decisions made while writing this spec

- **Encryption.** A passphrase is required. The secrets (workflow keyring, MFA key, optional external ADB key) are sealed in their own archive entry with a key derived from the passphrase (scrypt or argon2id) and AES-256-GCM. The rest of the archive is not encrypted. The UI and the docs say the file must be kept private.
- **Entry points.** v1 ships three entry points sharing one restore implementation:
  - in-place restore from the console on a running instance;
  - restore on the setup screen of a fresh install;
  - the command-line restore against a stopped stack.

  The console and setup-screen entry points use a restore-pending marker that the supervisor applies on the next start, so the restore itself always runs offline, before web or the orchestrator opens a database.
- **Schema rule.** From the release that ships backups, every schema change in either app needs a migration. The prerelease practice of editing the initial schema directly ends with that release. `AGENTS.md` and `CONTRIBUTING.md` are updated to say so.
- **Storage.** Backups go to a dedicated `backups` volume mounted into the `rebroid` service. A `BACKUPS_DIR` setting lets operators point it at a bind mount instead.
- **Ownership.** The orchestrator owns backup jobs, the archive, Docker volume transfer and restore coordination. Web owns its database snapshot, its migrations and its own restore fixups. Neither app touches the other's database.

### Archive format

- The archive is a Zip64 file named `rebroid-backup-<UTC timestamp>.zip`. It is written as `.partial` and renamed when complete.
- **Entries:**
  - a manifest;
  - the web database snapshot and the device icons;
  - the orchestrator database snapshot, the orchestrator settings file and the runtime snapshots;
  - the sealed secrets entry;
  - one entry per included APK, named by content hash;
  - one entry per included profile volume.
- **Compression:** database files are deflated. Volume entries are zstd-compressed GNU tar archives made with numeric ownership, xattrs, ACLs and sparse-file support, and are stored in the zip without further compression. Zip alone can't keep Android's numeric uid/gid, modes, symlinks or xattrs.
- **Manifest fields:**
  - format name and `formatVersion`;
  - the Rebroid version that made it and the creation time;
  - the web schema version;
  - the list of applied orchestrator migrations;
  - a SHA-256 for every entry;
  - the options used;
  - what the secrets entry contains and which key derivation it uses;
  - the included APKs;
  - the included volumes;
  - the skipped devices with their reasons.
- **Volume entries are identified by application ID plus the profile names they serve, never by Docker volume name.** Volume names come from the resource prefix, which can differ on the target host. Profiles sharing one volume are stored once.
- Restore keeps a reader for every `formatVersion` that has shipped.

### What is included

- **Always:**
  - both databases, taken as online snapshots (SQLite backup API or `VACUUM INTO`, never a file copy, because both databases use WAL);
  - device icons;
  - the orchestrator settings file;
  - runtime snapshots;
  - the workflow keyring and the MFA key, in the sealed entry.
- **By option:**
  - APKs referenced by the orchestrator database (on by default);
  - the external ADB key (off by default);
  - profile volumes of persistent profiles.
- **Never:**
  - runtime logs;
  - the GApps cache and packages;
  - built runtime images;
  - the NextAuth secret, the orchestrator shared secret, the TLS certificate and firewall agent secrets, which all belong to the host.
- The two database snapshots are not mutually consistent. Web rows that point at a deleted orchestrator entity (recent devices, workflow shortcuts) are acceptable, because those reads already handle deleted devices.

### Volume exclusion policy

The volume exclusion policy is pure: it turns backup options into a tar exclusion list.

- **Always excluded:**
  - per-app `cache` and `code_cache` directories, for both legacy and multi-user layouts;
  - `dalvik-cache`;
  - `tombstones`, `anr`, `system/dropbox`.
- **With Skip user files:** everything under `media/<user>/` is also excluded, except `Android/data`, `Android/obb` and `Android/media`.
- **Never excluded:** `/data/data`, `/data/user*`, `/data/app` and `/data/system`.

### Volume transfer

- A new capability under the Docker contracts runs a short-lived volume archive helper. It follows the managed GApps worker's rules: no secrets, no Docker socket, no network, and the operation slot is held through cancellation and cleanup.
- **Backup mode:** the volume is mounted read-only, the only added capability is `DAC_READ_SEARCH`, and the helper writes `tar | zstd` to stdout. The orchestrator writes the stream into the zip entry and hashes it as it goes.
- **Restore mode:** the volume is mounted read-write, the added capabilities are `CHOWN`, `FOWNER`, `DAC_OVERRIDE`, `MKNOD` and `SETFCAP`, and the helper reads the tar from stdin.
- The helper runs the app image, which must therefore ship GNU tar and zstd.
- The direct reads of volume mountpoints used by runtime downloads today are not used for backups.

### Backup jobs

- The orchestrator gets a `backups` module with a `backup_jobs` table:
  - ID, owner, options, status (`queued`, `running`, `completed`, `failed`, `cancelled`), phase, bytes written, estimated total, file name, error, timestamps;
  - the devices it stopped, so they can be started again.
- Only one backup job runs at a time.
- **Space check:** before starting, the job estimates its size from volume usage, database sizes and APK sizes. It refuses to start when the backups directory lacks space.
- **Device claims:** each included device takes a lifecycle reservation for the duration of its copy, using the existing reservation and runtime-identity guards. Running devices are either stopped (admitted work is drained first, as Stop always does) and started again afterwards, or skipped, depending on the option. Devices the job stopped are started again on completion, failure and cancellation.
- **Progress:** reported through the existing event subscription mechanism.
- **Cancel:** stops the helper, removes the partial file and releases every claim.

### Orchestrator HTTP API

These endpoints go into the generated API contracts:

- create a backup job (options and passphrase), with the web snapshot contribution streamed in the same request or a follow-up upload bound to the job;
- get a job and list jobs;
- cancel a job;
- list backup files with their manifest summary;
- download a backup file with Range support;
- delete a backup file;
- estimate the size for a set of options;
- upload a backup file into the backups directory;
- run the restore preflight for a backup file and passphrase, and return its report;
- schedule a restore from a passed preflight;
- read the last restore result.

### Web

- **Migration runner.** The web database gets an ordered migration runner that steps `user_version` forward. Today the web database accepts only a fresh database or an exact version match. An unknown newer version is still refused.
- **Snapshot producer.** It writes an online snapshot of the web database, the device icons and the MFA key for a backup job, and hands them to the orchestrator.
- **Staged database preparer.** It takes a staged copy of a backed-up web database and:
  - runs the migrations;
  - bumps the auth epoch so every restored session is invalid;
  - clears login rate limits, MFA setup tokens and maintenance jobs;
  - keeps API tokens and reports how many there are, for the token warning;
  - appends a restore audit event.

  It is exposed as a command the restore coordinator can run offline.
- **Backups page.** A new **Administration → Backups** page, admin only, through the BFF with `getCurrentUser()`:
  - the backup list;
  - the create dialog;
  - job progress;
  - download through the edge with Range support;
  - delete.

  - upload a backup;
  - restore, with the preflight report, the confirmation and the Restoring screen.

  It follows the console's conventions: a full-width settings layout and the standard Notice for status banners. Every action writes an audit event.
- **Restore confirmation.** Starting a restore re-verifies the initiating session and asks for the administrator's password and a typed confirmation. The audit event for starting a restore is written to the current database before the restart, so it survives in the pre-restore folder.
- **Restoring screen.** After a restore is scheduled, every signed-in console shows a Restoring notice. The initiating console shows a full Restoring screen that polls web's health endpoint and goes to sign-in once the console answers.
- **Restore result.** After sign-in, administrators see the last restore result in a Notice on the Backups page until they dismiss it. This covers success with warnings, and failure with rollback.
- **Setup screen.** After signing in with the initial administrator password, the setup screen offers **Restore from backup** only while the instance holds no state beyond the initial administrator. The upload is rejected once the instance has other users, devices or workflows.

### Restore

- **One offline restore.** A `restore` role in the app image's launcher runs the restore with web and the orchestrator stopped. All three entry points end up there:
  - **Command line:** the operator runs the role directly against a stopped stack.
  - **Setup screen and console:** the backup is already in the backups directory and a preflight has passed. The orchestrator writes a restore-pending marker there, holding the backup file name and the preflight ID, then asks the supervisor to restart. The offline restore reuses the preflight's staged files, which are already decrypted, migrated and prepared, so the passphrase is never stored. It checks the staged files' checksums again and continues from step 7. On start, the supervisor sees the marker and runs the `restore` role before starting the orchestrator, web and the edge. The container's `unless-stopped` restart policy covers the restart. The marker is removed when the restore finishes or rolls back, so a crash during a restore can't loop.
- **Preflight (console and setup screen).** It runs while the instance keeps serving. It does steps 1–6 below into a preflight staging directory and checks free space for the staged files, the restored volumes and, if chosen, the copies of current volumes. Its report lists:
  - the backup's date, version and options;
  - the devices in the backup;
  - devices on this instance that the backup doesn't contain (they become untracked; their volumes are kept);
  - running devices that will be stopped;
  - the space needed and available;
  - warnings such as API tokens and missing runtime images.

  A preflight is valid for one restore, expires after a short time, and is discarded if a backup or another preflight starts.
- **Quiescing a running instance.** After confirmation, the orchestrator:
  - stops admitting new work (device starts, workflow runs, lifecycle changes, uploads, new backups) and returns a "restore in progress" conflict for them;
  - drains admitted work and stops every running device through the normal Stop path, under the existing reservation guards;
  - then writes the marker and requests the restart.

  If stopping a device fails, the restore is abandoned: admission reopens, the marker isn't written, and the result says which device blocked it.
- **Current device data.** Restoring onto a running instance can collide with existing profile volumes, because volume names are derived from the application ID and profile name. Docker can't rename volumes, so by default each colliding volume is first copied by the helper into a `pre-restore-<timestamp>` volume, then emptied and filled from the backup. The confirmation shows the space this needs. If the administrator turns off **Keep current device data**, colliding volumes are emptied without a copy, and the result says device data can't be rolled back. Volumes that don't collide are left alone.
- **Order:**
  1. Validate the zip, the manifest and every checksum.
  2. Open the sealed secrets entry with the passphrase.
  3. Refuse if the host sets `WORKFLOW_INPUT_ENCRYPTION_KEYS` or `MFA_ENCRYPTION_KEY` in the environment.
  4. Check schema compatibility. The web schema version, and every orchestrator migration in the backup, must be known to this build.
  5. Extract the databases and files to a staging directory.
  6. Run the web staged preparer and the orchestrator staged preparer.
  7. Move the current databases, settings, keys and icons to a `pre-restore-<timestamp>` folder.
  8. Swap in the staged files.
  9. For each volume entry: compute the volume name under the current resource prefix. If a volume with that name exists, copy it aside (unless the administrator opted out) and empty it; otherwise create it. Extract the backup through the restore helper and write the volume name back to the device rows.
  10. Restore APKs into the content-hash store, holding the publication lock for each hash.
  11. Write the restore result to the backups directory, outside both databases, so it survives a rollback and web can show it after sign-in.
- **Rollback:** a failure before the swap leaves the current state untouched. A failure after the swap:
  - moves the pre-restore folder back;
  - removes the volumes this restore created;
  - copies the saved `pre-restore` volumes back into the volumes they came from.

  The instance then starts on its previous state and the result explains the failure.
- **Orchestrator staged preparer.** It runs the migrations, then:
  - sets every device to stopped with no container ID and a reset lifecycle stage;
  - clears lifecycle jobs and reservations;
  - marks active automation runs as interrupted, keeping run IDs and event order;
  - flags devices whose runtime image is missing on this host as needing a rebuild from their recipe;
  - marks external devices as needing to be attached again.

  The first start reconciles Docker explicitly.
- Volumes on the host that the restored database doesn't track are left alone and listed in the summary.

### Schema changes

- The orchestrator gets a new `backup_jobs` table.
- Device rows need a way to show "image needs rebuild" and "needs reattach" after a restore, if the current statuses can't express them.
- Web needs no new tables for v1. The restore audit event uses the existing audit table.

## Testing Decisions

- **What a good test is:** tests check external behaviour through each module's public interface, with real SQLite files in temporary directories where a database is involved, not mocked queries. They don't assert on internal call order or private helpers.
- **Tests are written per module:**
  - **Manifest:**
    - writing then reading each `formatVersion`;
    - rejecting unknown formats, missing entries and checksum mismatches;
    - the compatibility check (unknown web schema version, unknown orchestrator migration, exact match, older backup).
  - **Archive writer and reader:**
    - Zip64 with entries larger than 4 GiB, simulated with sparse or streamed input;
    - stored versus deflated entries;
    - a cancelled write leaves no file.
  - **Secrets bundle:**
    - sealing and opening;
    - a wrong passphrase fails without partial output;
    - the contents list matches the options.
  - **Volume exclusion policy:** the exact exclusion list for each combination of options, including multi-user paths and the `Android/data`, `Android/obb` and `Android/media` exceptions.
  - **Web migration runner:**
    - fresh databases;
    - every past version up to the current one;
    - newer versions are refused.

    This extends the existing web database tests.
  - **Web staged preparer:** against real staged web databases, check the epoch bump, the cleared tables, kept tokens and the audit event.
  - **Orchestrator staged preparer:** against real staged orchestrator databases, check:
    - device, job, run and external-device fixups;
    - that run IDs and event sequences are preserved.
  - **Backup job service:** with fakes of the Docker contracts and the lifecycle facade, check:
    - running devices are stopped and started again, or skipped;
    - claims are released on success, failure and cancel;
    - the space check refuses;
    - only one job runs at a time.
  - **Restore coordinator:** with fakes of the Docker contracts, check:
    - order of steps;
    - rollback before and after the swap;
    - volumes created under the current prefix and device rows rewritten;
    - colliding volumes copied aside then replaced, or replaced without a copy when opted out, and restored from their copies on rollback;
    - untracked volumes left alone;
    - refusal when environment keys are set;
    - the marker removed after success and after rollback.
  - **Restore preflight:** against real backup files and staged SQLite, check the report (devices only in the backup, devices only on this instance, running devices, space needed, warnings) and that the current state is unchanged.
  - **Restore admission:** with fakes of the lifecycle facade, check that once a restore is confirmed, new work is refused with the restore conflict, admitted work drains, running devices stop, and a failed stop reopens admission without writing the marker.
  - **Supervisor:** starting with a marker present runs the restore role before any other role, and a failed restore still starts the roles on the rolled-back state.
  - **Volume archive helper:** in the `test:backend-services` suite, alongside the Google Play worker fixture, a real container check that backup-mode output contains the expected paths and excludes the rest. Ownership, modes, symlinks and xattrs are checked on the tar contents.
- **Old-release fixtures.** Each release commits fixture databases, one per app, generated by that release. The web migration runner tests and the orchestrator staged preparer tests migrate every committed fixture. A release that breaks an old backup fails these tests.
- **Prior art:**
  - the web database tests, which use temporary directories and real SQLite;
  - the orchestrator repository tests and the `AppModule` integration test, which use real SQLite through TypeORM;
  - the Google Play worker service tests, which test a helper container behind the Docker contracts;
  - the Google Play patcher fixture script in `test:backend-services`.
- **Commands:** run the owning workspace's tests, `pnpm check` for the cross-app change, and `pnpm test:backend-services` for the helper container.

## Out of Scope

- In-place restore on deployments that run web and the orchestrator as separate roles instead of the default combined service. They use the command-line restore.
- Serving a maintenance page from the edge while the container restarts. The console's own Restoring screen covers the downtime.
- Merging a backup into existing state, or restoring a single device.
- Restoring a newer backup onto an older Rebroid.
- Encrypting the whole archive.
- Scheduled backups and retention.
- Off-host targets such as S3 or SFTP.
- Backing up built runtime images, the GApps cache or runtime logs.
- Copying a running device's data without stopping it.

## Further Notes

- Docs to update when this ships:
  - **`docs/operations.md`, Backups section:** replace the manual volume copy with the console and command-line procedures, and keep the manual copy as a fallback;
  - **`docs/deployment.md`, Updates section:** suggest taking a backup first;
  - **`docs/configuration.md`:** add `BACKUPS_DIR`;
  - **`CONTRIBUTING.md`:** the migration rule and the old-release fixtures.
- The rule in `AGENTS.md` about editing the initial SQLite schemas during prerelease changes with this feature.
- The `backups` volume must be added to the main Compose file and to the test stack. `pnpm test:compose` checks the wiring.
- Natural follow-ups once this exists:
  - scheduled backups on top of scheduled tasks;
  - importing one device from a backup (same staging pipeline, copying one device's rows and volume).

## Comments

Implementation notes (stage 3, 2026-12-13). Design and interfaces: `design.md`; tickets 01–13 resolved.

- **Progress** is polled through the BFF (`GET /api/v1/backups/jobs/:id`), not the event subscription mechanism.
- **Device flags** use existing columns: "needs a rebuild" is `failure.code = 'runtime_image_missing'` on a stopped device; "needs reattach" is the external device's connection state `disconnected` with `verification_required`.
- **External ADB key**: the `external-adb-keys` volume is now also mounted read-write into `rebroid` at `/app/external-adb-keys`. After a restore that includes it, the operator restarts `external-adb`.
- **Supervisor restart** happens in place on `SIGUSR2` (stop roles, check marker/journal, restart roles) rather than by exiting the container.
- **Interrupted restores** roll back from an on-disk journal on the next start.
- **Not exercised on a real engine:** an end-to-end backup and console restore in the built app image (only podman smoke runs of the helper and a CLI restore with a throwaway image), cross-filesystem moves, Firefox, and dev-mode downloads/uploads (no edge in dev).
- **Known gaps:** a download request for a missing file is still audited (authorization happens before the lookup, to avoid revealing file names); `apkBytes` in the preflight counts APKs already in the store; restored volume size in the preflight is a compressed lower bound.
