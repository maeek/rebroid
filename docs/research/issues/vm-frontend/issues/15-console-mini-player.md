# VM console in the mini-player

Status: resolved
Type: task
Blocked by: 11

Spec: ../spec.md (Console player: Mini-player).

- **Provider.** `PinnedViewerProvider` gains a VM entry kind that renders the console player at mini size. One pinned viewer at a time, of either kind.
- **Pinning.** Pinning from the VM page keeps the session; when the page is left, a pinned console mints a new session itself if its own closes.
- **Close reasons.** They show in the mini-player chrome.

Done when: tests cover pin, unpin, replacing a device pin with a VM pin and back, and the console closing on `machine_stopped` while pinned. The device mini-player tests pass unchanged.

## Answer

- **Provider.** `PinnedViewerContext` gained `registerVm` / `unregisterVm`; `PinnedViewerProvider` keeps a `vms` map beside `viewers`, and `pin`, `restore`, `closePlayer` and `minimize` work for either kind through the one `pinned` id (`vm:<hostId>/<uuid>`), so there is one pinned viewer at a time. Device behaviour and its tests are unchanged.
- **Keeping the session.** The machine page renders `VmDockedConsole`. Under the provider, the provider owns the `VmConsole` (rendered through a portal into a DOM element it moves): the element sits in the page's dock while docked and in the mini-player when pinned, so the same player instance and WebSocket carry over in both directions and across navigation. The page shows a "The console is in the mini-player / Show here" state while pinned. An unpinned console goes with its page. Without a provider (full page, tests) `VmDockedConsole` renders `VmConsole` inline.
- **Mini size.** `ConsolePlayer` gained `variant='mini'` (screen only, scaling fixed to fit, fills the frame, view-scaled until the mini-player is expanded, then input passes through, as the spec says), `onPin` (a toolbar button, desktop only) and `onClosure`. In the mini frame, states show as a title with the first action (`MiniState`) instead of the full state view. `DesktopMiniPlayer` gained a `status` text beside the name; the pinned console puts the close reason there.
- **New session.** The pinned player keeps its own reconnect rules: after `machine_stopped` it mints a new session once the machine runs again. For that, the provider runs its own `VirtualMachineEventsProvider` only while the console is pinned (the page's stream covers the docked case).
- **Frame ratio.** The mini frame is fixed 16:9 with the screen letterboxed; the guest's size is not reported to the provider.
- **Preview.** `/skeleton-contract-test?editor=vm-mini-player` (`&closes=idle|revoked`, `&abilities=view-only`). Checked in Chromium (light, dark, OLED, phone width); screenshots are `t15-*` in the shots folder. On phones there is no pin button (minimize is desktop-only, like devices). The preview's event stream mint answers 401 (no session), which only shows as console noise. Firefox was not run; the new code uses no new CSS beyond existing mini-player styles, but DOM re-parenting of the noVNC canvas should be checked in Firefox.
- **Known gap.** The docked console is filled in after hydration, so the dock is empty for a moment on first paint.
