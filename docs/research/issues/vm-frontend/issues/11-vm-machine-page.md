# VM machine page

Status: ready-for-agent
Type: task
Blocked by: 09, 12

Spec: ../spec.md (VM machine page).

- **Route.** `/machines/vm/[hostId]/[uuid]`, feature-gated and behind `virtual-machines:view`.
- **Layout.** The device page layout with the console player forced on top. The placement toggle is hidden, and the two-pane switch works on phones.
- **Header** with the power button and menu.
- **Tabs:** Overview (with the edit dialog for name, icon, tags and note), Console (readiness, clipboard state, keyboard layout, setup), Hardware (with XML), Activity (admins) and Settings (autostart).
- **Loading.** A `loading.tsx` skeleton.

Done when: component tests cover each tab with full and minimal abilities; the edit dialog validates against the tag and note limits; the activity tab filters by `<hostId>/<uuid>`; and `feature-gated-routes.spec.ts` lists the route.
