# VM permission ids and abilities

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Permissions).

- **Permission ids.**
  - Add `virtual-machines:view`, `:start`, `:stop`, `:restart`, `:change-autostart`, `:edit-details`, `:configure-console` and `:view-backend-details` to `PermissionId` in `@rebroid/core` and to `shared/permissions/permissions.ts`, in the `virtual-machines` category.
  - Add English and Polish names and descriptions in `settingsUsers.json`. Each description says that `view` is required.
  - None goes in `defaultUserPermissions`, and all go in `fullPermissions`.
- **Abilities.** Add `shared/permissions/virtual-machines.ts` exporting `virtualMachineAbilities(permissions, isPlatformAdmin)`. It returns one boolean per action, plus the console capabilities from `vmConsoleCapabilitiesFor`.
- **Shell user.** `ShellUser` gains `canViewVirtualMachines`.
- **Prerequisite check.** The permission editor flags a VM permission granted without `view`, using the mechanism existing prerequisite descriptions use. If there is no such mechanism, the description alone states the prerequisite.

Done when: unit tests cover every id, the `view` prerequisite, and admins having all abilities. The editor lists the group in both languages. `pnpm check` passes.
