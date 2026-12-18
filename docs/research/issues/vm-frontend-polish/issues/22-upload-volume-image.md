# 22: Upload an image to a pool

**What to build:** Admins can upload an image file into a storage pool, with progress and cancel, streamed through the BFF and orchestrator to a libvirt volume.

**Blocked by:** 21

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Upload with progress and cancel
- [x] Large files do not load into memory
- [x] Errors and size limits map to safe results
- [x] Uploaded volume appears in the grid

## Answer

Admins can upload an image file into an active storage pool from the pool page, streamed end to end.

- Web: an Upload button next to the volumes grid filters (disabled while the pool is inactive) opens a ResponsiveDialog (dialog on desktop, drawer on mobile) with a file picker (`.qcow2`, `.raw`, `.img`, `.iso`) and a volume name that defaults to the cleaned file name. Name and size are checked in `shared/model/virtual-machines/volume-upload-input.ts`. A progress bar and a Cancel upload button show while it runs; the grid refreshes afterwards, also after a cancel. A taken name shows on the name field, other failures in a Notice (en and pl).
- Transport, browser to orchestrator: the same pattern as backup uploads. The browser posts the raw file with XHR (`upload-volume-image.ts`, progress from `upload.onprogress`, abort cancels) to `/virtual-machines/transfer/volumes?host&pool&name`. A new edge location in `deploy/edge/nginx.conf.template` (no body limit, no buffering, 1 h timeouts) routes it straight to the orchestrator, so the body never passes through web or the browser's memory. The orchestrator route (`virtual-machines/transfer/volume-upload-routes.ts`) asks web to authorize the session (`/api/internal/virtual-machines/volume-upload/authorize`: platform administrator, feature on, same-origin check), validates name, `Content-Length` (required, 1 byte to 512 GiB) and content type, then calls `StoragePoolLifecycleService.uploadVolume` as scope `all`. Web audits the result (`virtual_machine.volume.uploaded`, success or failure) through `/api/internal/virtual-machines/volume-upload/uploaded`.
- Orchestrator to libvirt: `LibvirtStoragePoolLifecyclePort.uploadVolume`. The service is admitted as `vm_change` for the whole transfer and serialized per pool, checks that the pool is active and has free space (`insufficient_space`, HTTP 507). The adapter opens a dedicated libvirt connection (new `LibvirtHostConnection.openDedicatedClient`, no keepalive, so the transfer never holds a pooled call), checks the name is free, creates the volume with `storageVolCreateXml` (capacity = byte length, format from the extension: qcow2, raw for `.raw`/`.img`, iso), opens `storageVolUpload` and pipes the request stream into it with backpressure (`pipeline`), then refreshes the pool. libvirt-rpc already had the upload stream (`UploadStream`); the allowlist gained `REMOTE_PROC_STORAGE_VOL_CREATE_XML` and `REMOTE_PROC_STORAGE_POOL_REFRESH`, regenerated.
- Cleanup and errors: on failure or cancel (the request closing aborts the signal) the partial volume is deleted on the upload connection, falling back to a pooled delete; a leftover is only logged. Failures map to the closed adapter error set (404, 409 `conflict` for a taken name, 409 for an inactive pool, 503 for host trouble), never raw libvirt text; unknown errors are 500 with a fixed message.
- Fake: `InMemoryLibvirt` implements `uploadVolume` (consumes the body, checks the length, removes the volume on failure or abort).
- Checks run: targeted orchestrator jest (route, adapter upload spec, in-memory fake, storage-pool controller), targeted vitest (input model, upload helper, dialog, internal routes, inventory pages, i18n), typecheck of both apps, eslint and prettier on touched files, `libvirt-rpc:check`. No `openapi.json` entry: the route is a plain Fastify edge route, like `/backups/transfer/`. No browser verification (no dev servers, per the process rule).
- Limits: the upload needs `Content-Length` (the capacity must be declared when the volume is created), so chunked bodies are refused with 411; the 512 GiB cap is a constant (`MAX_VOLUME_UPLOAD_BYTES`), not configurable. Only directory-style pools with a file volume format were considered; other pool types are untested. A qcow2 file is stored byte for byte, so the volume's capacity in the grid is read back from the pool after the refresh. Not verified against a real libvirt daemon here (the integration script needs one).
