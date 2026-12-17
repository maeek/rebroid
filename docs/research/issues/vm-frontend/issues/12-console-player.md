# Console player and VM console

Status: ready-for-agent
Type: task
Blocked by: 08, 10

Spec: ../spec.md (Console player).

- **noVNC.** Add `@novnc/novnc` through the shared catalog, pinned past 1.7.0, or as its own ESM chunk. Load it client-only.
- **Player.** `shared/ui/console-player/` with:
  - the session factory;
  - its own WebSocket handed to `RFB`, so it can read close codes;
  - the resizable height (a splitter with keyboard control, stored in `localStorage`);
  - the scaling modes;
  - the toolbar (send keys, clipboard, fullscreen, full page);
  - the in-place states table;
  - the close-reason texts and Reconnect rules;
  - mobile touch and the keyboard button.
- **Mint route.** `POST /api/bff/virtual-machines/machines/[hostId]/[uuid]/console/sessions` with the before-and-after checks.
- **VM wrapper.** `features/virtual-machines/console/vm-console.tsx`, plus the automation banner from the stream.
- **Full page.** The full-page route `/viewer/vm/[hostId]/[uuid]`.

Done when:
- component tests against `@rebroid/rfb/testing` behind a test WebSocket cover the spec's player list;
- the route spec covers a revocation between the two checks;
- a Playwright check in Firefox and Chromium covers resize and scaling;
- the server bundle contains no noVNC.
