# Machines routes, redirects and recent machines

Status: resolved
Type: task
Blocked by: 01

Spec: ../spec.md (Machine routes; the sidebar's recent list).

Move the device pages under `/machines` with no behaviour change:
- `/devices` → `/machines`;
- `/devices/new` → `/machines/new/android`;
- `/devices/[slug]` → `/machines/android/[slug]`;
- `/devices/external/[id]` → `/machines/external/[id]`.

- **Redirects.** The old routes answer with permanent redirects that keep the query string, declared in one place.
- **Links.** Update every internal link, workspace search result, notification link, `revalidatePath` call, e2e test and preview to the new routes.
- **Page text.** Page titles and texts say "Machines".
- **Recent machines.** The sidebar's recent list becomes a recent machines list with a kind glyph on each icon. It contains devices only until ticket 09.

Done when: a test covers each old route's redirect, query string included; no source references the old paths outside the redirect table; e2e device specs pass on the new routes; and the web check passes.

## Answer

- Routes moved with `git mv`: `/machines` (inventory, still in an `(inventory)` group so its loader is not inherited), `/machines/new/android` (the old `/devices/new` page, chooser logic unchanged), `/machines/android/[slug]`, `/machines/external/[id]`. `/viewer/devices/[id]` and `/api/bff/devices/*` are unchanged.
- Redirects live only in `apps/web/src/lib/navigation/legacy-redirects.cjs`, used by `next.config.js`. They are permanent (308) and Next keeps the query string; `/devices/external` (the old list alias) goes to `/machines?source=external`. Covered by `legacy-redirects.spec.ts` and the Playwright spec `e2e/legacy-device-redirects.spec.ts`, and checked with curl on a dev server.
- Internal links, `revalidatePath`, nav config, notification/search links, unit tests and e2e specs now use the new paths. Orchestrator API paths (`/devices/...` sent to the orchestrator) are untouched.
- Page text: list title, breadcrumbs, "Back to ...", overview "Recent/All machines", trigger links say Machines (en and pl). `Add device` and "devices" counts inside the list are left for the later tickets.
- Recent list: each entry has a 12 px kind glyph (Android or external device) on its icon.
- `/apks` and `/admin/apk-review` are not touched here; they belong to the Registry ticket (03), so the nav's Registry item still points to `/apks`.
- Nav review (ticket 01): no visual or nav bugs found for admin or plain user in light, dark, OLED and phone width (sidebar, bottom bar, More drawer, Administration groups). Observations: the non-admin user has no Overview item (the spec lists it for everyone, and the admin Overview points to `/platform` rather than `/`); the Virtual machines group is absent while the flag is off, as specified.
