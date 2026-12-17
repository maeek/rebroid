# VM actions in the scheduler

Status: ready-for-agent
Type: task
Blocked by: 07

Spec: ../spec.md (Scheduled tasks, features, health and backups: Scheduler form).

- **Machine picker.** The scheduled task form gains a machine picker payload field for "Start virtual machine" and "Shut down virtual machine". It is a searchable select over `GET machines` (scope `all`) and stores `{ hostId, uuid }`.
- **Payload schema.** Extend the strict zod payload in `server/orchestrator/scheduled-tasks/actions.ts` for those two types only.
- **Task table.** The table shows the machine name, or "Machine not found".

Done when: form tests cover picking, editing an existing task, a missing machine, and switching action resetting the payload. Action specs cover payload validation.
