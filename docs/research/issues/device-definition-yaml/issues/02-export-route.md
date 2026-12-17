# Export route handler

Status: resolved
Type: task
Blocked by: 01

Spec: ../spec.md ("Export endpoint").

BFF route `GET /api/bff/devices/[id]/definition` returns the YAML from `serialize` as an attachment named after the device. Reads stored state only (`getSanitizedAccessibleApplication`, the device detail access check) and the APK hash through the existing APK selection read. Never writes.

Done when a route spec covers the attachment response and the access check.

## Answer

`GET /api/bff/devices/[id]/definition` (`apps/web/src/app/api/bff/devices/[id]/definition/route.ts`). Uses `getSanitizedAccessibleApplication` (same owner-or-admin check as the device detail) and the APK selection read for the hash; an unavailable APK exports without `sha256`. File name `<name>.rebroid.yaml`. Route spec covers the attachment and access check.
