# Console revocation: owner, account, run identity and feature

Status: ready-for-agent
Type: task
Blocked by: 06; foundation 10

Spec: ../spec.md (Console sessions and the grant flow, step 5).

- **Owner change.** When the metadata store reports a new owner, close sessions minted with scope `owner` for anyone but the new owner. Admission and every recheck also compare the stored owner.
- **Run identity.**
  - On `resynced` for a host, re-read the console info of each machine with sessions, and close those whose domain id changed or that are no longer running or paused.
  - A `disconnected` change drops sessions on that host that haven't been admitted yet.
  - An upstream stream error closes with `upstream_failed`.
- **Feature off.** Close every console and refuse mints.
- **Account revocation.**
  - Add `POST /virtual-machines/console/sessions/revoke { ownerUserIds }` (shared secret, no caller headers), which closes those users' sessions and refuses their pending mints.
  - In web, add the `vm-console` step to the viewer-revocation maintenance job. It calls the endpoint in batches of 256, like `revokeViewerSessionsForUsers`, and is marked complete like the other steps. Jobs already queued run the new step too.
  - Check that every path that enqueues viewer revocation today covers consoles: sign-out of all sessions, password change, disable, permission change and deletion.

Done when: Seam 1 covers each close path, and an admin session (scope `all`) surviving an owner change. Web tests cover the new step: run, retry and completion, a legacy-format job, and authorize refusing while the step is pending. Both apps' checks pass.
