# Shared machine state badge

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Shared state badge).

- **Component.** Extract a kind-neutral `MachineStateBadge` into `shared/ui/machine-state/`. It takes a tone, a label, an optional reason and a stale flag, and comes in the chip, dot and text variants that `AppStatusIndicator` uses.
- **Devices.** Device code maps through `getAppStatusKey` and `getAppStatusTone` into it. The rendered output is unchanged.
- **VMs.** Add `virtualMachineState(summary, { inFlightShutdown, stale })`, which returns label key and tone per the spec's table.

Done when: device inventory and detail tests pass unchanged; the VM mapper has a table test; and light, dark and OLED were checked with a non-default accent.
