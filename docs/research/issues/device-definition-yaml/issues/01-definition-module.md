# Device definition module: parse, serialize, toCreateFormValues

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Implementation Decisions: "The format", "A device definition module in the web app"; Testing Decisions).

Add a pure module under `apps/web/src/features/applications/definition/` that holds all knowledge of the `rebroid.io/device/v1` / `ManagedDevice` YAML format:

- `parse`: text to definition or an error naming the document path. Size cap, alias limit, exactly one document, expected `apiVersion` and `kind`, unknown keys rejected, `idleTimeout` durations (`30s`, `15m`, `2h`, `never`). No range checks.
- `serialize`: stored device detail plus APK sha256 to YAML. Leaves out runtime state, owner, profiles, APK path and id, icon, transport, ADB port and managed GPU arguments. Image kept as stored. `-1` written as `never`.
- `toCreateFormValues`: definition, create form defaults, field access and a ReDroid image check to create form values plus a not-applied list with reasons. ReDroid arguments split with `displayValuesFromArgs`.
- Keep new optional `spec` sections easy to add (a later stage adds an egress gateway section).

Done when the spec's parse, serialize, toCreateFormValues and round-trip cases are covered by co-located tests.

## Answer

Implemented in `apps/web/src/features/applications/definition/device-definition.ts` (`parseDeviceDefinition`, `serializeDeviceDefinition`, `toCreateFormValues`) with table-style tests in `device-definition.spec.ts`, including a create → export → import → create round trip of runtime arguments. Limits: 64 KB, 20 YAML aliases. New optional `spec` sections are added in `specSections` plus the three operations.
