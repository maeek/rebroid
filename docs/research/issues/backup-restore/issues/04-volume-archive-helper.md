# Docker volume archive helper capability

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Volume transfer; Testing Decisions: "Volume archive helper"). Design: ../design.md ("Docker: volume archive helper").

- Port `apps/orchestrator/src/docker/contracts/docker-volume-archive.port.ts` and service in `docker/volumes/services/`, bound with `useExisting` and exported by `DockerVolumesModule`. Extract the helper-image resolution shared with `docker-volume-size-measurement.service.ts` (honour `BACKUP_HELPER_IMAGE`; add the config key `app.backups.helperImage`).
- Modes: export (`tar | zstd` to stdout, read-only mount, `DAC_READ_SEARCH` only), import (stdin, read-write, `CHOWN FOWNER DAC_OVERRIDE MKNOD SETFCAP`), copy, empty, free-space (`df`), plus volume list/exists/create/remove. Tar: `--numeric-owner --xattrs --xattrs-include='*' --acls --sparse`, excludes with `--anchored --no-wildcards-match-slash --wildcards`. No shell interpolation of untrusted values.
- `deploy/app/Dockerfile`: add GNU `tar` and `zstd` to the runner image.
- Unit tests with a fake engine (container options, capabilities, cleanup on success, failure and abort, operation slot held through cleanup).
- Real-container check in `test:backend-services`: a script (like `scripts/test-gapps-patcher.sh`) that builds a small Alpine image with tar and zstd (or the app image's runner stage if practical), creates a throwaway volume with known files (ownership, modes, symlinks, xattrs, a `cache` dir, `media/0/DCIM` and `media/0/Android/data`), runs the helper in export mode with the exclusion list from `volumeExclusions` (ticket 03; if not merged yet, inline the expected patterns in the script and note it), and checks the tar listing. It removes everything it created. Try it with `CONTAINER_ENGINE=podman`; report whether it ran.

Done when orchestrator tests, lint and typecheck pass.

## Answer

`DOCKER_VOLUME_ARCHIVE` (export/import/copy/empty/free space/volume ops) in `docker/volumes`, shared helper-image lookup, tar+zstd in the app image, `pnpm test:volume-archive-helper` in `test:backend-services` (passed with podman).
