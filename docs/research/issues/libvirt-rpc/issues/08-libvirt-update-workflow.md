# libvirt update workflow

Status: resolved
Type: task
Blocked by: 06

Spec: ../spec.md (Modules: Updates).

A scheduled and manually dispatched GitHub workflow that finds the latest stable libvirt release, bumps the pin file (version, URL, SHA-256), regenerates, runs the package tests and the daemon integration suite with a daemon of that release where available, and opens a pull request only when they pass. A change to the encoding of an existing allowlisted procedure fails the run for manual review.

Prior art: `.github/workflows/scrcpy-update.yml` and `apps/display-sidecar/scripts/scrcpy-release.mjs`.

Done when the workflow runs on `workflow_dispatch` in a dry-run mode locally checkable (the release-detection script has `node --test` tests) and the documented update procedure is in the package README.

Also: verify the release tarball's GPG signature (`.asc`) against libvirt's signing key before bumping the pin, and cache `packages/libvirt-rpc/.cache` in CI keyed by the pin file.

Also (from ticket 06): cache the daemon image build in CI (keyed by the pin), and consider a `--serve` mode in the integration runner for re-recording fixtures.

## Answer

Merged to `feat/libvirt-rpc` (683361fc, 8b7abdd5). Workflow `libvirt-update.yml` (weekly + dispatch), `libvirt-update.mts` (current, bump, encoding-diff), GPG check against the committed libvirt key (fingerprint 453B…4C9C, expires 2027-09-04), CI caches. Not run on GitHub; actionlint not run; `--serve` not added.
