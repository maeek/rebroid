# 05: Remove host: danger zone with typed confirmation

**What to build:** A Danger zone section sits directly under Connection. Removing a host needs typing the host name in a dialog that states that machines and apps using the host become unusable and lists them. After removal those machines and apps are hidden from their owners and visible to admins only (backend change).

**Blocked by:** 03

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Danger zone is under Connection
- [x] Dialog lists affected machines and apps and requires the typed host name
- [x] After removal affected machines and apps are admin-only on the backend
- [x] Tests cover the visibility change and the typed confirmation
- [x] Documented in the glossary or operator docs if behaviour is operator-facing

## Answer

- The host page now shows a Danger zone section directly under Connection (before Overview). Remote hosts only.
- The remove dialog reuses `ConfirmMutationDialog` with `confirmationText`: Remove stays disabled until the host name is typed. It says machines and apps that use the host become unusable and are visible to administrators only, and lists the host's machines from the live list. While the host's inventory is unavailable it says the machines cannot be listed. English and Polish.
- Backend: migration `1800000018000` adds `hostRemovedAt` to `virtual_machine_metadata`. When a host is removed, `MachineMetadataService` marks its rows (also in the sweep, for a host removed while the orchestrator was down). `ownerOf` returns no owner for marked rows, so the machines are admin-only like unowned ones. The owner stays on the row, and the mark clears when the host's snapshot shows the machines again (host added again within the grace period).
- Libvirt hosts have no Android apps tied to them, so the dialog lists machines only. Scheduled power tasks that name the host are admin-only already and fail with a not-found run result.
- Tests: three metadata service specs (hidden from owner, restored on re-add, survives restart) and the host page specs for the typed name and the machine list.
- Glossary updated (Machine record).
