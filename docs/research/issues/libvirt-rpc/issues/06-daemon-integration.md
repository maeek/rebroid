# Integration suite against a containerised daemon

Status: resolved
Type: task
Blocked by: 04, 05

Spec: ../spec.md (Testing Decisions: same seam, real daemon; Repository wiring: integration script and CI job).

A container image or script that runs libvirtd without KVM, and a suite that drives the public client against it: `test:///default` for domains, events and errors; a directory pool for real upload and download. A package script outside the default `pnpm test`, and a Linux job in `.github/workflows/checks.yml`.

Prior art: `scripts/test-egress-adapter.sh`, `scripts/test-volume-archive-helper.mjs`, `scripts/container-engine.mjs` (this Mac has podman, not docker).

Done when the suite passes locally under podman and the CI job is defined.

Also (from ticket 07): run the daemon with `listen_tls` and throwaway certificates and connect with `connectTls`, to confirm the certificate accept byte against a real daemon.

Also (from ticket 05): record a real daemon-side stream error on the pinned libvirt release to replace the hand-built fixture, if the daemon no longer crashes.

## Answer

Merged to `feat/libvirt-rpc` (3f1bfb2b, 3bf64caa). 11/11 against libvirt 12.10.0 built from the pinned tarball under podman, over TCP and TLS. TLS accept byte confirmed; real upload error recorded. CI job `libvirt-rpc-integration` not yet run on GitHub, no layer cache. Notes: side-session-notes/…/libvirt-rpc/06-notes.md.
