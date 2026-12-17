# VM actions in the scheduler

Status: resolved
Type: task
Blocked by: 07

Spec: ../spec.md (Scheduled tasks, features, health and backups: Scheduler form).

- **Machine picker.** The scheduled task form gains a machine picker payload field for "Start virtual machine" and "Shut down virtual machine". It is a searchable select over `GET machines` (scope `all`) and stores `{ hostId, uuid }`.
- **Payload schema.** Extend the strict zod payload in `server/orchestrator/scheduled-tasks/actions.ts` for those two types only.
- **Task table.** The table shows the machine name, or "Machine not found".

Done when: form tests cover picking, editing an existing task, a missing machine, and switching action resetting the payload. Action specs cover payload validation.

## Answer

- The picker is a searchable select (`SingleSelectCombobox`) placed under Action. Each option shows the display name (or libvirt name), then libvirt name, host and state. It reads `GET /api/bff/virtual-machines/machines` through the BFF only while the form or a power task needs it.
- Switching the action clears the payload. Create and Save stay disabled until a machine is picked.
- A stored machine the host no longer lists shows as "Machine not found" in the picker (with an error line) and in the table in the danger tone. A host that has not been read yet never counts as missing.
- Payload schema: strict union in `actions.ts`; the two machine actions require `{ hostId, uuid }`, every other action rejects it. The orchestrator `ScheduledTaskPayloadDto`, `openapi.json` and `schema.ts` gained optional `hostId` and `uuid` so the web type matches (hand-edited spec, `openapi:check` passes).
- The web zod `machineSummarySchema` was missing `displayName` and `icon`, which broke typecheck on this branch and would have stripped the name. Added both.
- On narrow screens the machine name sits in the task detail line, which the grid hides in compact cards.
- Added a `scheduler-machines` fixture to the skeleton contract route for previewing.
