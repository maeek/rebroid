# 22: Upload an image to a pool

**What to build:** Admins can upload an image file into a storage pool, with progress and cancel, streamed through the BFF and orchestrator to a libvirt volume.

**Blocked by:** 21

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Upload with progress and cancel
- [ ] Large files do not load into memory
- [ ] Errors and size limits map to safe results
- [ ] Uploaded volume appears in the grid
