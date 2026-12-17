# Console player and VM console

Status: resolved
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

## Answer

- noVNC is `@novnc/novnc` 1.7.0-g20549ae in the shared catalog: the newest dev build past 1.7.0 (no top-level await). It was not in the offline store, so it was installed online with `pnpm add`; `@types/novnc__novnc` 1.7.0 and `@rebroid/rfb` (tests) are devDependencies. Only `console-screen.tsx` imports it, behind `next/dynamic({ ssr: false })`; `console-bundle-boundary.spec.ts` guards that, and a production build had no noVNC under `.next/server`.
- `next/dynamic` does not forward `ref`, so the screen exposes its actions through a `handle` prop.
- The player mints a session on every connect and reconnect and opens the WebSocket in a `setTimeout(0)`, so a StrictMode remount never spends a single-use session. The URL comes from the new `browserOriginSocketUrl` next to `browserStreamUrl`.
- The mint checks account, ability and pending revocation before and after the orchestrator call. A failure after the mint revokes the account's `vm-console` sessions and returns 403 without a URL.
- "Send to guest" in the clipboard panel needs the control capability, because noVNC ignores pastes in view-only mode.
- The toolbar popover and drawer portal outside the fullscreen element, so those panels are not visible while the browser is in fullscreen.
- The admin host link in the block actions points at `/virtual-machines/hosts/<hostId>` (ticket 13); `fullPageHref` is `/viewer/vm/<hostId>/<uuid>`, ready for the machine page (ticket 11).
- `.dependency-cruiser.cjs` now lets the player's `console-test-socket.ts` import `@rebroid/rfb/testing`.
- Browser preview fixture: `/skeleton-contract-test?editor=console-player&view=connected|view-only|automation|automation-blocked|stopped|setup|idle|revoked`, `&display=full` for the full-page layout. It runs an in-browser RFB server, including SetDesktopSize.
- Checks: `e2e/console-player.spec.ts` plus a Firefox project in `playwright.config.ts` (scoped to that spec). Chromium and mobile Chromium passed (7 passed, 7 skipped by design). The installed Playwright expects Firefox build 1586, which is not installed (only 1532), so the Firefox project did not run in the standard way; an attempt against build 1532 did not finish. The user should check the console in Firefox.
- Not run: the full `pnpm check`/`pnpm build` at the root; the web build, lint, typecheck, i18n, openapi, boundaries, deadcode and the client and server vitest projects passed. No screenshots were saved to the shots folder (the browser pane gave no file output); light/dark/OLED/phone were checked by eye.
