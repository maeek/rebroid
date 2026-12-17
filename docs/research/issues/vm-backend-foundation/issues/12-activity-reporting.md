# Activity reporting

Status: resolved
Type: task
Blocked by: 11

Spec: ../spec.md (VM domain: Activity reporting; Web server changes).

**Orchestrator.**
- **In-flight matching.** Each lifecycle action records an in-flight operation per machine. A matching libvirt event within a short window counts as Rebroid's own.
- **Outside changes.** Unmatched lifecycle, define and undefine events are recorded as outside changes. Config events are not.
- **Outbox.** A new outbox table, in its own migration, holds actions and outside changes with their actor: the calling user (passed by the BFF), a scheduled task by name, or "Outside Rebroid".
- **Delivery.** A sender delivers the outbox to a new internal web endpoint behind the shared secret. It retries with backoff and deletes rows once delivered. Rows past the audit retention are dropped.

**Web app.**
- The internal endpoint writes audit events through the existing audit service.
- Add actor kinds for scheduled tasks and outside changes, with a web migration step if the audit schema needs one.
- The activity query and export show those actors with readable labels.

Done when: Seam 1 tests cover:
- an own action not being reported as an outside change;
- an outside start reported;
- a scheduled-task actor;
- delivery retried while the web endpoint fails, then delivered.

Web tests cover the endpoint and the actor labels. Both apps' checks pass, including `pnpm migrations:check`.

## Answer

Every lifecycle action is now reported with its actor, and changes made outside Rebroid are reported as "Outside Rebroid". `MachineActivityRecorder` is bound to the lifecycle service's `MachineActionJournal`: an action explains the libvirt events it produces (start: started and resumed; shutdown and force off: stopped; pause; resume) while it runs and for 10 s after it ends, a shutdown for 5 min, and each event only once; unexplained started, stopped, paused, resumed, defined and undefined events of machines become outside changes, config events, networks and pools are not reported. The actor is the calling user from `x-rebroid-vm-user`, a scheduled task by name (ticket 13 passes it in the action context) or outside. Entries go into `virtual_machine_activity_outbox` (own migration), which `ActivityOutboxSender` posts to the new internal web endpoint `POST /api/internal/virtual-machines/activity` (shared secret), oldest first, deleting rows once the web app answers 200, retrying with a delay from 1 s to 5 min, dropping rows the web app rejects as invalid and rows past the audit retention (the web app reports its retention in each answer; 30 days until the first). The web app writes them through the audit service at their real time (once per `reportId`), with a new `actor_kind` column (web migration step 11) for scheduled tasks and outside changes; the activity table, search and CSV export show "Scheduled task: <name>" and "Outside Rebroid" (en and pl). Deviations: only machine events are reported; a start refused for the open-machine limit is not recorded; the endpoint awaits its write through a new `recordAuditEventNow`; the CSV gained an `actor_kind` column.
