# Live VM event stream hook

Status: ready-for-agent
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
