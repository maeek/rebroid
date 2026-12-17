# Platform browser-access helper and WebSocket frame limits

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Ownership and module shape: platform helper; The pipe: frame limit).

A pure refactor, so VM code can admit browser WebSockets without importing device code:
- **The helper.** Move `terminalBrowserCredentials` and the "authorize with web using the service secret" fetch (timeout, `redirect: 'error'`, nothing logged) out of `docker-maintenance` into a platform module, such as `apps/orchestrator/src/browser-access/`. The Docker terminal imports it from there. Add a boundary rule that lets domain modules import it.
- **Frame limits.** Raise the global `@fastify/websocket` `maxPayload` to 512 KiB. Make sure every WebSocket route enforces its own limit:
  - the terminal already checks `terminalFrameLimit`;
  - the automation run stream and the VM event stream get explicit checks where they accept client frames.

Done when: the Docker terminal's specs pass unchanged; new tests show the automation and VM streams refusing frames over their limit; `pnpm check` and `pnpm boundaries` pass.

## Answer

Moved the browser credential filter and the "ask web with the service secret" fetch into `apps/orchestrator/src/browser-access/` (plain helpers, `askWebInternal` returns the JSON body or null). The Docker terminal uses it; its specs pass unchanged. Boundary rule lets VM/libvirt import `browser-access`. Global `maxPayload` raised to 512 KiB (`common/websocket-frame-limit.ts`); the automation run stream and VM event stream close with 1009 on client frames over 1 KiB; tests added. Terminal keeps its 16 KiB check.
