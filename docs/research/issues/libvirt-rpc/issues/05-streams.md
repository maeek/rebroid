# Streams: upload, download, console

Status: resolved
Type: task
Blocked by: 03

Spec: ../spec.md (Modules: Streams; stories 36–42).

Upload `Writable`, download `Readable` with socket pause, duplex console, finish and abort handshakes, 256 KiB chunks, the shared-connection refusal for read streams and a dedicated-connection helper. Add `STORAGE_VOL_UPLOAD`, `STORAGE_VOL_DOWNLOAD` and `DOMAIN_OPEN_CONSOLE` to the allowlist, console marked duplex in the override table.

Done when fixture scenarios cover upload with finish, download with pause and resume, abort from either side, a daemon-side stream error and console duplex.

## Answer

Merged to `feat/libvirt-rpc` (97191088..57614c86). Daemon-error fixtures are hand-built (libvirt 12.5.0 crashes on a failed stream write). Console is unverified against a real guest and its output is unbounded. The shared-connection refusal is a plain Error. Notes: side-session-notes/…/libvirt-rpc/05-notes.md.
