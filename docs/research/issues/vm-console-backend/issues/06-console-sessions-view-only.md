# Console sessions: mint, edge route, web authorize and the view-only pipe

Status: resolved
Type: task
Blocked by: 02, 03, 12; foundation 09–12

Spec: ../spec.md (Console sessions and the grant flow, steps 1–4; The pipe; Reporting).

The first end-to-end console, view-only: every input, clipboard and resize message is dropped whatever capabilities are requested. Ticket 07 enables them.

- **Mint.** `POST …/machines/{uuid}/console/sessions`:
  - checks the scope, host, state, console info and limits;
  - takes a single-use in-memory session with a 60 s admit window, bound to the user, scope, host, UUID and domain id;
  - returns the session DTO.
- **Edge.** Add `location ^~ /console/vm/sessions/` to `deploy/edge/nginx.conf.template` as in the spec: no buffering, 60 s timeouts.
- **Web.** Add `GET /api/internal/vm-console/authorize` behind the service secret, modelled on `docker-terminal/authorize`. It checks:
  - the current user and session identity;
  - the session's user;
  - `hasPendingViewerRevocation(user, 'vm-console')`, with the step added to `ViewerRevocationKind` and `ViewerRevocationStep` (the revocation job step itself is ticket 08);
  - the console permission;
  - the feature.

  It answers `{ userId, accountSessionId, capabilities }`. The three console permission ids go into the shared permission list, per the spec's open decision 3.
- **Orchestrator WebSocket** `/console/vm/sessions/:id`, registered in `main.ts`:
  - `preValidation` admission with the shared browser-access helper (ticket 12);
  - the same 403 for unknown, expired, used and refused ids;
  - the domain checks;
  - the session marked admitted.
- **The pipe.**
  - The upstream handshake with VNC auth and shared=1, the downstream handshake, and `ServerInit` forwarded.
  - The parser and filter with `{ control: false, clipboard: false, resizeLocked: true }`.
  - Backpressure: 8 MiB and 2 MiB watermarks with a 30 s `slow_client`, and a 1 MiB upstream cap.
  - The 512 KiB frame limit.
  - Close codes and reasons from the closed list.
- **The monitor.** Modelled on `monitorDockerTerminalSession`: setup 10 s, recheck and ping every 10 s against the web route, idle 60 min on user input, lifetime 8 h. It closes on a recheck failure or a capability loss.
- **Lifecycle close.** Close on a `stopped` or `undefined` change for the machine, and on shutdown.
- **Limits:** per VM, per user and global, configurable.
- **Reporting.** `vm.console.opened` through the activity outbox, the open and close log lines, and the metrics.

Done when: Seam 1, with the fake RFB server and a fake web authorize server, covers:
- mint by scope and each 409 and 429;
- single use and expiry;
- uniform refusals;
- both handshakes;
- frames reaching the browser;
- every input type dropped;
- protocol errors;
- backpressure;
- idle, lifetime and recheck closes;
- stop and undefine closes;
- limits;
- the activity event.

Web tests cover the authorize route. `pnpm check` and `pnpm openapi:check` pass in both apps.

## Answer

Console sessions work end to end for a view-only console. `POST /virtual-machines/hosts/{hostId}/machines/{uuid}/console/sessions` checks scope, state, console info and limits (`409 console_unavailable_state | console_setup_required | console_restart_required | console_unreachable`, `429 console_session_limit`) and returns a single-use in-memory session valid for 60 s. The edge (`/console/vm/sessions/`) hands the browser's WebSocket to the orchestrator, which claims the session, asks the web app's new `GET /api/internal/vm-console/authorize` (service secret, browser cookie, the three `x-rebroid-vm-console-*` headers; it checks the account, its current session, pending revocation, the `virtual-machines:open-console` permission and the feature) and refuses every failure with the same `403`. The pipe does the machine's RFB handshake (always shared, VNC password), the browser's, forwards `ServerInit` and splices through `@rebroid/rfb`'s filter, which drops every input type and the clipboard, audio and resize pseudo-encodings for now (`consolePolicyOf` is the single place ticket 07 changes). Backpressure pauses the machine at 8 MiB buffered and closes a stalled viewer after 30 s. The monitor closes on idle, lifetime, a missed ping, and a failed web recheck every 10 s. Lifecycle, owner, host, feature, account and shutdown events close consoles with a typed close reason. An opened console is reported to the activity log (`virtual_machine.console_opened`). Three console permissions, five limit settings, metrics, OpenAPI and a Seam 1 suite with a fake RFB server and a fake web authorize route are in. Deviations: `slow_client` closes with 1013; all consoles are view-only regardless of grant; the revocation job step is left to ticket 08.
