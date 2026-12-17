# Ownership, tags and notes

Status: resolved
Type: task
Blocked by: 02, 09

Spec: ../spec.md (VM domain: Ownership and metadata; Web server changes (owner cleanup)).

Add the VM metadata table, keyed by host and UUID, in its own migration: owner (nullable), tags (bounded), note (bounded), created, updated and last-seen times.

- **Reads** merge metadata into summaries and detail. Scope filtering now uses the owner.
- **Writes:**
  - `PUT …/metadata` for tags and note, from the owner or `all`;
  - `PUT …/owner` to assign or transfer an owner, `all` only.

  The machine must exist in a connected snapshot.
- **Last seen** is updated from connected snapshots only.
- **Orphan cleanup.** Register a scheduled-task action with a predefined daily task. It deletes rows unseen for the grace period (configurable, default 30 days). The clock doesn't advance while the host is unreachable or removed.
- **Deleted users.** An internal orchestrator endpoint clears VM ownership for a deleted user. The web app's owner-cleanup path calls it the same way device owners are handled.

Done when: Seam 1 tests cover merge, scope by owner, survival across a rename and a redefine with the same UUID, an outage not advancing the clock, cleanup after the grace period, and clearing a deleted user. `pnpm check`, `pnpm migrations:check` and `pnpm openapi:check` pass, and the web app's checks too.

## Answer

VM metadata now lives in `virtual_machine_metadata` (own migration 1800000013000): owner (nullable), tags (at most 20 of 1 to 32 characters), note (at most 2000), created, updated and last-seen times, keyed by host and UUID with no foreign key, so it survives renames, redefines and host removal. `MachineMetadataStore` keeps it in memory and replaces 09's `MACHINE_OWNERSHIP` default, so reads merge owner, tags and note into summaries, details and stream events and owner scope filters by it. `PUT .../machines/{uuid}/metadata` (owner or `all`) and `PUT .../owner` (`all` only) are behind the feature flag and in OpenAPI, require the machine in a connected snapshot, and announce the change through the read model. Last seen comes from connected snapshots only. The orphan clock accumulates "missing while the host's snapshot was live" time, so an unreachable, disabled or removed host (or an orchestrator restart) adds nothing; the predefined daily task `clean_orphaned_vm_metadata` (flag-gated) deletes rows missing for `VM_ORPHAN_GRACE_DAYS` (default 30, validated 1 to 3650). `POST /virtual-machines/owners/clear` clears a deleted user's ownership; the web app's viewer-revocation maintenance job calls it for deleted accounts and retries until it succeeds. Deviations: rows of a removed host are never deleted; blank rows are not stored; 09's API spec setup now uses the real store; DTO owner parameter became an annotation object.
