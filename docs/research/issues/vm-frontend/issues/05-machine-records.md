# Machine records: display name and icon

Status: resolved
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

## Answer

- **Semantics: omitted fields stay unchanged.** `PUT …/metadata` takes `tags`, `note`, `displayName` and `icon`, all optional. A null `displayName` or `icon` clears it. `tags` and `note` reject null (an empty string clears the note). Existing tags-and-note callers keep working.
- **Validation.** `displayName` is trimmed, 1 to 64 characters, no control characters (blank is a 400, null clears). `icon` must be a key of `machineIconKeys` in `@rebroid/core/machines/icons` (linux, ubuntu, debian, fedora, arch, opensuse, windows, freebsd, android, server, desktop, terminal) or null. The orchestrator and the web activity route (zod) are the two runtime consumers.
- **Migration** `1800000017000` adds nullable `displayName` and `icon` columns. A stored icon key that a later release drops reads as no icon.
- **Responses.** Summaries, details (and so the stream) and the metadata/owner responses carry `displayName` and `icon`. The activity report's `machine` gains optional `displayName` and `icon`; the web audit route stores them in the details, and the resource label stays the libvirt name. Renames and icon changes are not audited.
- ADR-0004 amended. `openapi.json` and `schema.ts` were regenerated from a locally started orchestrator, with paths kept in their committed order to keep the diff small.
