# VM machine page

Status: resolved
Type: task
Blocked by: 09, 12

Spec: ../spec.md (VM machine page).

- **Route.** `/machines/vm/[hostId]/[uuid]`, feature-gated and behind `virtual-machines:view`.
- **Layout.** The device page layout with the console player forced on top. The placement toggle is hidden, and the two-pane switch works on phones.
- **Header** with the power button and menu.
- **Tabs:** Overview (with the edit dialog for name, icon, tags and note), Console (readiness, clipboard state, keyboard layout, setup), Hardware (with XML), Activity (admins) and Settings (autostart).
- **Loading.** A `loading.tsx` skeleton.

Done when: component tests cover each tab with full and minimal abilities; the edit dialog validates against the tag and note limits; the activity tab filters by `<hostId>/<uuid>`; and `feature-gated-routes.spec.ts` lists the route.

## Answer

- **Route.** `/machines/vm/[hostId]/[uuid]` (`requireFeature`, then `virtual-machines:view`; a machine the caller cannot read is a 404). The page is `features/virtual-machines/machine/` with a `loading.tsx` skeleton; `feature-gated-routes.spec.ts` lists it. Opening it calls `rememberRecentAppAction` with the `vm:` id.
- **Layout.** `AppDeviceLayout` gained a `placement="top"` prop (hides the toggle and always stacks) and a `machine` identity prop (icon, status and the labels for the phone pane switch). Phones get the same Console / sections switch as devices.
- **Tabs.** Overview, Console (needs `open-console` or `configure-console`), Hardware (`view-backend-details`; XML read on the server only for that tab), Activity (admins), Settings (`change-autostart`). A `?view=` the account cannot open falls back to Overview with a Notice. The header power button is the one quick action; the menu holds the rest plus Open full page, and Force off and Reset ask first. Actions wait while the host is unreachable or stale.
- **One runner per page.** `useVirtualMachineActionRunner` keeps its in-flight and busy state per hook instance, so the page creates one and passes it down (`VirtualMachineActionRunner`). It gained `shutdownExpired(target)`: after the 120 s the page shows a warning Notice with Force off.
- **Edit dialog.** Name (empty or equal to the libvirt name stores none), icon (the shared picker), tags (chip field), note. It sends only changed fields and checks the limits (64 / 20 tags / 32 per tag / 2000) from the new `shared/model/virtual-machines/machine-metadata-limits.ts`, which the action's zod now shares.
- **Activity key.** The audit recorder now stores `resourceId = <hostId>/<uuid>` for `virtual_machine` events (it was the UUID alone), as the spec says. `loadApplicationActivity`, the activity table's `application.resourceType`, the activity search route (`resourceType` and `deviceId` up to 200 chars) and `readAuditEvent` take the scope. Events written before this change keep the bare UUID and do not show on the tab.
- **Console tab.** Reuses the admin readiness section, adds Set up console, Reboot (restart required) and a keyboard layout select. The player and the tab share `useVirtualMachineConsoleInfo`.
- **Preview.** `/skeleton-contract-test?editor=vm-machine` with `view=overview|console|hardware|activity|settings`, `state=running|shutoff|paused|setup`, `abilities=minimal`, `host=stale`, and `editor=vm-machine-loading`. Checked in Chromium at desktop (light, dark, OLED) and phone width; screenshots are in the shots folder as `t11-*`. Its actions call real Server Actions and fail without a host. Firefox was not run; no CSS beyond what the device layout already uses.
- **Not done.** Owner change for an unowned machine uses the transfer dialog (assign); Adopt and Release stay on the raw page. The loading breadcrumb reads "Application" (the device layout's fallback).

## Fix pass

Review fixes after tickets 01-14, 16-19 landed: the Applications and Virtual machines features no longer import each other (the device page layout moved to `shared/ui/device-page`, the VM action dialog and menu to `shared/ui/virtual-machine-actions`, the runner to `hooks/`), `virtual-machines` is a registered web feature domain, one VM state badge and one set of state predicates, one keyboard layout list, console Cancel and Disconnect abort the in-flight mint, the event stream backs off after a close right after its snapshot and drops a silent socket, `messageKey`s for server-side messages, authorization before input validation, Overview in the workspace destinations, and the Networking pages state that they cover virtual devices only. Left open: a `machines` i18n namespace (the keys stay in `applications.devices.*` and `sharedUi.machineState`), Firefox runs, the tile hover and focus ring nit, the `@types/novnc__novnc` catalog entry and the permanent legacy redirects.
