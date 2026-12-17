# Control and clipboard capabilities in the pipe

Status: resolved
Type: task
Blocked by: 06

Spec: ../spec.md (The pipe: client-to-server filtering and the pseudo-encoding filter).

Turn the view-only pipe into the capability-filtered one:
- The session's `control` and `clipboard`, intersected with web's answer at admission, set the filter policy.
- **`control`:** KeyEvent, PointerEvent, QEMU Extended Key Event and SetDesktopSize pass. SetDesktopSize is still dropped while an automation holds the resolution; until ticket 13 that flag is always false.
- **`clipboard`:** ClientCutText, plain and extended, passes. Without it, the extended clipboard pseudo-encoding is removed from SetEncodings.
- A recheck that loses a capability closes the socket with `revoked`.
- The mint response reports the clipboard state from the console info.

Done when: Seam 1 covers each capability combination against the fake server's recorded messages, a capability loss on recheck, and the SetEncodings rewrite. Ticket 04's harness has a test showing that QEMU sends no `ServerCutText` to a client without the clipboard encoding. If QEMU does send it, stop and record that under `## Answer`: the spec then needs a server-message filter. `pnpm check` passes.

## Answer

`consolePolicyOf` now gives a console exactly the capabilities its session holds (asked at mint, granted by web at admission): `control` passes KeyEvent, PointerEvent, QEMU extended key events and SetDesktopSize (`resizeLocked` is false until ticket 13), `clipboard` passes ClientCutText (plain and extended) and keeps the extended clipboard pseudo-encoding in SetEncodings. The mint DTO and activity report the effective capabilities and the clipboard state of the console info. A recheck that loses a held capability already closed the socket `revoked`; tests added. Seam 1 covers each combination against the fake server's recorded messages and the SetEncodings rewrite. Ticket 04's integration test shows QEMU sends no ServerCutText to a client without the clipboard encoding, so no server-message filter is needed. No deviations.
