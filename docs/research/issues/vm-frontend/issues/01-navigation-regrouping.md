# Navigation regrouping

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Information architecture).

Regroup the sidebar, the mobile bottom bar and its "More" drawer into the user zone and the new Administration groups. Existing URLs stay; only grouping and labels change. Machines and Registry keep pointing at `/devices` and `/apks` until ticket 02.

- **`protected-navigation-config.ts`:**
  - **User zone:** Overview, Machines (label only), Registry (label only), and Automations.
  - **`adminSections`:** Docker, Virtual machines, Android, Networking, System, Integrations and Security, as in the spec's table.
  - **Labels:** "Server" becomes "System"; Operations overview becomes "System info"; System health becomes "System metrics"; Display service becomes "Sessions"; Android defaults becomes "Defaults".
  - "Review and audit" goes away: Audit log moves to Security, and APK review stays linked until ticket 03.
- **Virtual machines group:**
  - Hosts is shown to admins whatever the flag says.
  - Machines, Networks and Storage pools need `feature.virtual-machines`.
  - Until tickets 13, 14 and 16 land, its items point at placeholder pages that render `PlatformRouteUnavailable`, or are left out. Pick one and say which in the Answer.
- **Text:** `shell.json` in English and Polish.

Done when: navigation config tests cover admin, a user with `apks:review` only, and a plain user, each with the VM flag on and off. `pnpm i18n:check` and the web check pass.

## Answer

- Virtual machines group: the four items are fully configured in `adminSections` (Hosts without a flag, the rest behind `feature.virtual-machines`) but are left out of the output until their pages exist. `unbuiltPages` in `protected-navigation-config.ts` lists them; tickets 13, 14 and 16 remove their own hrefs from it. Tests pass a `built` override to cover the group with the flag on and off.
- Docker's first item is labelled "Docker overview" (not "Overview") so search results do not show two "Overview" entries. Sidebar section "Devices" is now "Machines" ("All machines", "New machine"); links still go to `/devices`, `/devices/new` and `/apks`.
- APK review stays linked: for a reviewer without admin it is the only item, for an admin who may review it is the last item of Security. Security audit sits in Security with Audit log.
- "Feature management" keeps its label and moves to System. Page headings are unchanged; only navigation labels changed. Playwright specs that name sidebar labels were updated but not run.

## Revision

`feature.virtual-machines` is now a plain manual toggle. Hosts is behind the flag like the other VM items, so the whole Virtual machines group, its search destinations and VM recents are hidden while the flag is off.
