# Navigation regrouping

Status: ready-for-agent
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
