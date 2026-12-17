# Live VM event stream hook

Status: resolved
Type: task
Blocked by: 07

Spec: ../spec.md (Live stream).

- **Mint route.** `POST /api/bff/virtual-machines/events` mints a token and returns `{ streamUrl, expiresAt }`, with the URL built like the run-event stream's.
- **Hook.** `useVirtualMachineEvents` with a provider: one subscription per tab, which applies the snapshot, then patches machines, host read states and console automation state in the query cache.
- **Reconnects.**
  - Re-mint on a normal close.
  - Back off from 1.5 s to 30 s on errors.
  - Refetch `GET machines` after a reconnect.
  - Stop on 401, 403 or 404.
  - Pause after 5 minutes hidden, and resume on visibility.
- **Host notices.** A `HostReadStatusNotices` component for unavailable and stale hosts.

Done when: hook tests against a fake WebSocket cover each reconnect rule and the patching, and the notice has component tests.

## Answer

- **Route.** `POST /api/bff/virtual-machines/events` needs `view` and the feature flag, mints for the caller's scope and returns `{ streamUrl, expiresAt }`. The URL builder moved out of the run-event service into `server/orchestrator/browser-stream-url.ts`, which both streams use.
- **Cache.** Machines and hosts live under `['virtual-machines', 'machines']` (`VirtualMachineList`); console automation state under `['virtual-machines', 'console-automation']` as a map keyed `hostId/uuid`. A machine removal also clears its console entry.
- **Hook.** `VirtualMachineEventsProvider` (prop `enabled`) holds the one subscription; a provider nested in another adds none. `useVirtualMachineEvents()` returns `{ status }` (`connecting`, `live`, `reconnecting`, `paused`, `stopped`); pages show "host is connecting" while it is `connecting`. It takes no `scope` argument: the token's scope is set by the BFF.
- **Reconnect rules.** A close after the snapshot without an error mints again at once; an error or a close before the snapshot backs off 1.5 s to 30 s (reset by a snapshot). Events before the first snapshot are dropped. Every reconnect refetches `GET machines` after its snapshot. 401, 403 and 404 (by status or code) stop it; five minutes hidden pauses it and visibility resumes it.
- **Notices.** `HostReadStatusNotices` (`shared/ui/machine-state`) shows one Notice per host that is unavailable ("not known yet") or stale ("States are from 14:02"); disabled hosts show none; a changed host key is a danger notice. Strings are in `virtualMachines.hostNotice`.
- **Known, not mine.** `pnpm typecheck` fails on `server/orchestrator/virtual-machines/schemas.ts(35)` from ticket 05: `machineSummarySchema` lacks `displayName` and `icon`.
