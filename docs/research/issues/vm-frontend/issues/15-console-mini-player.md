# VM console in the mini-player

Status: ready-for-agent
Type: task
Blocked by: 11

Spec: ../spec.md (Console player: Mini-player).

- **Provider.** `PinnedViewerProvider` gains a VM entry kind that renders the console player at mini size. One pinned viewer at a time, of either kind.
- **Pinning.** Pinning from the VM page keeps the session; when the page is left, a pinned console mints a new session itself if its own closes.
- **Close reasons.** They show in the mini-player chrome.

Done when: tests cover pin, unpin, replacing a device pin with a VM pin and back, and the console closing on `machine_stopped` while pinned. The device mini-player tests pass unchanged.
