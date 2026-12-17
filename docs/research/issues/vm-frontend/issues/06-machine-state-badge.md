# Shared machine state badge

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Shared state badge).

- **Component.** Extract a kind-neutral `MachineStateBadge` into `shared/ui/machine-state/`. It takes a tone, a label, an optional reason and a stale flag, and comes in the chip, dot and text variants that `AppStatusIndicator` uses.
- **Devices.** Device code maps through `getAppStatusKey` and `getAppStatusTone` into it. The rendered output is unchanged.
- **VMs.** Add `virtualMachineState(summary, { inFlightShutdown, stale })`, which returns label key and tone per the spec's table.

Done when: device inventory and detail tests pass unchanged; the VM mapper has a table test; and light, dark and OLED were checked with a non-default accent.

## Answer

- `MachineStateBadge` (`shared/ui/machine-state`) takes `tone` (`BadgeTone | 'muted'`), `label`, `reason`, `stale` and the existing `label`/`icon`/`dot`/`text` variants. `AppStatusIndicator` now only maps through `getAppStatusTone` into it; device markup is identical.
- `virtualMachineState(summary, { inFlightShutdown, stale })` in `shared/model/machines` returns `{ labelKey, tone, reasonKey, stale }`. `blocked` shows as Running. A requested shutdown shows Shutting down unless the VM is already shutoff or crashed. Stale mutes the tone and keeps the label; the badge appends "Stale". Only paused machines carry a reason.
- Label strings live in `sharedUi.machineState` (en/pl). No label hook was added yet, because `pnpm deadcode` rejects unused files; the first VM consumer should translate `state.<labelKey>` and `reason.<reasonKey>`.
- Not checked in a browser: the device markup is unchanged and no VM surface exists yet. The muted tone uses `text-foreground-subtle` and the subtle dot.
