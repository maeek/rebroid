# VM server client, contracts, BFF reads and errors

Status: ready-for-agent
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
