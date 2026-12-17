# Export entry points

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (user stories 4, 5).

Add **Export definition** to the managed device row menu on the Devices page (list and gallery) and to the device configuration page's actions menu. It downloads the route from 02 and reports failures with a toast.

## Answer

**Export definition** in the Devices list row menu (`inventory-row.tsx`), the gallery card menu (`apps-list-item.tsx`) and the Configuration page's actions menu (`app-configuration-menu.tsx`). Client download in `definition/export-device-definition.ts` with a toast on failure.
