# Machine records: display name and icon

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Machine records for VMs).

This is an orchestrator change, made with the frontend because only the frontend uses it.

- **Migration.** One new migration adds nullable `display_name` (≤ 64 characters, trimmed) and `icon` (a key from the fixed set) to the machine metadata table. It never edits the committed ones.
- **Icon set.** The icon keys live in `@rebroid/core` (for example `@rebroid/core/machines/icons`), so both apps validate against one list. They need two runtime consumers, which the orchestrator and web give.
- **Metadata route.** `PUT …/machines/{uuid}/metadata` accepts `displayName` and `icon` alongside tags and note. Omitted fields stay unchanged, or the route keeps "replace" semantics with all four required; pick one and record it in the Answer. A null value clears the field.
- **Responses.** Summaries, details, the stream and the activity record carry `displayName` and `icon`. Renames and icon changes are not audited as lifecycle; they go through the existing metadata path.
- **Docs.** Update the ADR-0004 text with the amendment in the spec's Further Notes.

Done when: the seam 1 API tests cover set, clear, validation, survival across a libvirt rename, and survival during the grace period. `pnpm openapi:check` and the orchestrator check pass.
