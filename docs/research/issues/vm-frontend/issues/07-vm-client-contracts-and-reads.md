# VM server client, contracts, BFF reads and errors

Status: resolved
Type: task
Blocked by: 04

Spec: ../spec.md (BFF routes, Server Actions and contracts; Errors and i18n).

- **Server client.** `server/orchestrator/virtual-machines/{client,schemas,caller}.ts`. `caller.ts` builds the `x-rebroid-vm-user` and `x-rebroid-vm-scope` headers (`all` for admins).
- **Contracts.** `shared/contracts/virtual-machines.ts`, with aliases over the generated DTOs.
- **BFF read routes:**
  - `GET machines`;
  - `GET machines/[hostId]/[uuid]`, which leaves out hardware without `view-backend-details`;
  - `GET …/xml`;
  - `GET hosts`, `GET hosts/[hostId]` and `GET hosts/[hostId]/public-key?from=`;
  - networks, storage pools and volumes.

  Each checks the user, the flag (host routes excepted) and its permission, as in the spec's table.
- **Errors.** Add the error codes to `errors.json` (en, pl) and map orchestrator responses to them in `toActionError`.
- **Namespace.** Create the `virtualMachines` i18n namespace, with host states and reasons.

Done when: route specs cover unauthenticated, permission, flag, scope and 404 answers, the caller headers, and error mapping. `source-boundaries.spec.ts` and `pnpm i18n:check` pass.

## Answer

- Reads only: the Server Actions and the two token mints belong to later tickets. The client has one function per read route; host routes send no caller headers.
- `server/orchestrator/virtual-machines/reads.ts` holds the BFF read logic and `caller.ts` the checks, in the spec's order: signed-in account, flag, permission. Host routes skip the flag; networks, pools and volumes require it and an administrator.
- Machine detail returns `{ host, machine, console }` and drops `disks`, `interfaces` and `graphics` without `view-backend-details`. `GET hosts/[hostId]` lists hosts and picks one, because the orchestrator has no single-host route.
- Error copy is keyed by the orchestrator's codes (`errors.orchestrator.<code>`), not by new `vm_*` codes: `host_unavailable` and `unsupported` stand for the spec's `vm_host_unavailable` and `vm_unsupported`. `open_machine_quota_exceeded` and the six `console_*` codes got console-owned copy in en and pl.
- The `virtualMachines` namespace holds host states and reasons only so far. Contracts alias what exists today; icon keys, display name and the stream and console-session types wait for ticket 05 and the tickets that use them (the dead-code check rejects unused exports).
- `virtual-machine-state.ts` (ticket 06) fails `prettier`; not touched here.
