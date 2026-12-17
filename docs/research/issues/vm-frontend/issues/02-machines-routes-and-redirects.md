# Machines routes, redirects and recent machines

Status: ready-for-agent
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
