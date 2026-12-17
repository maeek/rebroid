# Shared automation console and lease contract

Status: resolved
Type: task
Blocked by: 07, 10, 11

Spec: ../spec.md (The automation console).

- **Contract.** `virtual-machines/contracts/vm-console-automation.port.ts` with `VmConsoleAutomationPort` and `VmConsoleLease`, bound to a token and exported by the module for phase 4.
- **One connection per VM.**
  - The first lease opens it with `openVnc` and the run binding, later leases share it, and the last release closes it.
  - It ends on the same events as viewer sessions (stop, run change, host, feature), and settles every lease's `ended`.
  - Global automation limit.
- **Resolution.**
  - `SetDesktopSize` at the first acquire. `native` on status 0, or on 4 followed by the size; otherwise `scaled`, with deterministic resampling and coordinate mapping.
  - A guest-side size change while leased switches to `scaled`.
  - `console_resolution_conflict` for a different resolution.
  - On the last release, restore the previous size, best effort.
- **Viewers.**
  - While leased, the pipe sets `resizeLocked`.
  - With `viewerInput: 'block'`, it also drops viewers' key and pointer input on that VM.
  - The VM event stream carries `console: { automation, viewerInput }`.
- **`keys`** with pacing.
- **`typeText`** uses `planText` with the VM's layout. Runs no key produces are pasted with the chord, after which the previous clipboard is restored where readable. Without the clipboard, it fails with `text_untypable` before sending anything.
- **`clipboard()`** is null unless `getConsoleInfo` reports `agent-connected`, read at call time.

Done when: Seam 1 covers sharing, `native` and `scaled`, a conflict, viewer resize dropped and input blocked while leased, `typeText` direct and pasted, `text_untypable`, clipboard gating, and `ended` on stop and on feature off. `pnpm check` and `pnpm boundaries` pass.

## Answer

Added the automation console. `VM_CONSOLE_AUTOMATION` (contract in `contracts/vm-console-automation.port.ts`, exported by the module) gives in-process callers a lease with screenshot, keys, typeText, pointer, clipboard, `ended` and `release`. One `RfbClient` per machine is opened through `openVnc` for the run's domain id, shared by all leases and closed by the last release; it is registered with the session service (`watchRun`) so stop, undefine, run change, host, feature and shutdown events end it and settle every lease's `ended`. At the first acquire it sets the resolution (`native` on status 0 or 4 followed by the size, otherwise `scaled` with deterministic nearest-neighbour resampling and pointer mapping; a guest-side change switches to scaled), refuses a different resolution with `console_resolution_conflict`, and restores the previous size on the last release. While leased, viewers' resizes are dropped, and with `viewerInput: 'block'` their key and pointer input too; the VM event stream (and GET console) carry `console: { automation, viewerInput }`. `typeText` types with the VM's layout and pastes the runs no key produces, restoring a readable clipboard, or fails with `text_untypable` before sending anything; `clipboard()` is null unless the console reports `agent-connected` at call time. Added `VM_CONSOLE_MAX_AUTOMATION` (32) and `VM_CONSOLE_KEY_PACING_MS` (10). Deviations: limit counts connections; RfbClient gained `snapshot()` and `extendedDesktopSize`; `clipboard().read` returns an empty string when the guest never answers.
