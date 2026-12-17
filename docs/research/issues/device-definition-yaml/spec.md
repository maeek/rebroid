# Device definition YAML: export and import

Status: ready-for-agent

## Problem Statement

A managed device's configuration exists only inside one Rebroid instance. The user cannot:

- keep a device setup in a file, in git or anywhere else outside Rebroid;
- move a device setup to another Rebroid instance or to another user;
- recreate a setup they removed without retyping every field from memory.

Clone helps only inside the same instance. It also leaves out the network policy, so even a clone needs manual fixes.

## Solution

Two actions, in the spirit of a Docker Compose file but for one device:

- **Export** downloads a managed device's configuration as a small YAML file. The file has the name, runtime image and arguments, resource limits, a reference to the APK, network policy and idle timeout. It has no APK binary, no icon, no profile data and no runtime state.
- **Import from file** opens the existing create device page with every field filled in from such a file. The user reviews the form and presses **Create** as usual. Import never creates or updates a device by itself.

Import goes through the create page, so imported values get the same validation, permission gating and server checks as typed ones. Examples are a duplicate name, an image the user may not use, or the open-device limit. If the file's APK is already in the user's APK library, it is selected. If not, the page says which APK the file expects and the user picks or uploads one.

## User Stories

1. As a device owner, I want to export a managed device's configuration to a file, so that I can keep its setup outside Rebroid.
2. As a device owner, I want the export to be readable YAML, so that I can review and edit it in any text editor.
3. As a device owner, I want the exported file named after the device, so that I can tell exported files apart.
4. As a device owner, I want export available from the device's row menu on the Devices page, so that I don't have to open the device first.
5. As a device owner, I want export available on the device detail page, so that I can export while looking at the device.
6. As a device owner, I want the export to leave out runtime state (status, container ids, timestamps, failures), so that the file describes only the setup.
7. As a device owner, I want the export to leave out profiles, so that the file doesn't refer to volumes that exist only on this device.
8. As a device owner, I want the export to leave out the arguments Rebroid adds for host GPU rendering, so that importing elsewhere uses that host's rendering setting.
9. As a device owner, I want the export to record which APK the device uses by hash, package and file name, so that an import can find the same APK again.
10. As a device owner, I want the export never to contain the APK file or icon, so that the file stays small and safe to commit.
11. As a device owner, I want the export to include the network policy (firewall, internet access, allowed CIDRs), so that an imported device keeps the same isolation.
12. As a device owner, I want the idle timeout exported as a readable duration such as `15m` or `never`, so that the file is easy to read and edit.
13. As a device owner, I want export to read only the device's stored configuration, so that exporting doesn't touch the running container.
14. As a user without access to a device, I want export of that device to be refused, so that I can't read other people's configurations.
15. As a device creator, I want an **Import from file** action next to **Add device** on the Devices page, so that I can start from a saved file.
16. As a device creator, I want **Import from file** on the create device page too, so that I can fill a form I already opened.
17. As a device creator, I want importing to open the create device page with the fields filled in, so that I can review everything before anything is created.
18. As a device creator, I want nothing created until I press **Create**, so that importing a file is never a surprise.
19. As a device creator, I want a clear error when the file isn't valid YAML, so that I know to fix the file.
20. As a device creator, I want a clear error when the file isn't a Rebroid device definition (wrong `apiVersion` or `kind`), so that I don't import an automation or another tool's file by mistake.
21. As a device creator, I want a file with several documents rejected with a clear message, so that I know one file holds one device.
22. As a device creator, I want a clear error that names the key when the file has an unknown key, so that I can spot typos.
23. As a device creator, I want very large files and YAML alias bombs refused, so that a hostile file can't freeze my browser.
24. As a device creator, I want a failed import to leave the form as it was, so that I don't lose what I already typed.
25. As a device creator, I want missing sections in the file to keep the form's defaults, so that I can write short hand-made files.
26. As a device creator, I want the name, image, resources, idle timeout and network settings filled in from the file, so that I don't retype them.
27. As a device creator, I want runtime arguments for a ReDroid image split back into the display profile, custom size and extra arguments, so that the form shows them the same way the manage page does.
28. As a device creator, I want runtime arguments for a non-ReDroid image filled into the custom arguments field, so that they are kept as written.
29. As a device creator, I want out-of-range values from the file to show as field errors, so that I can correct them in the form.
30. As a device creator, I want a duplicate name reported the same way as when I type it, so that I can rename the device before creating it.
31. As a device creator, I want an image I'm not allowed to use reported the same way as when I pick it, so that import gives me no extra access.
32. As a device creator whose permissions lock a field, I want that field to keep its default instead of the file's value, so that import can't bypass my permissions.
33. As a device creator whose permissions lock a field, I want a notice that lists each file value that wasn't applied and why, so that I know the result differs from the file.
34. As a device creator, I want a notice saying the form was filled from a named file, so that I know where the values came from.
35. As a device creator, I want the notice to ask me to review runtime arguments and network settings, so that I don't accept a file that weakens isolation without noticing.
36. As a device creator, I want the file's APK selected automatically when the same APK (by hash) is already in my APK library or shared with me, so that I don't upload it again.
37. As a device creator, I want to be told which APK the file expects (file name and package) when it isn't available, so that I can upload the right one.
38. As a device creator, I want to upload or pick the missing APK with the form's normal APK controls, so that import needs no special upload flow.
39. As a device creator, I want to be able to create the device without an APK when the file's APK isn't available, so that the missing APK doesn't block me.
40. As a device creator, I want the file never to make Rebroid download anything from a URL, so that an untrusted file can't make the server fetch arbitrary addresses.
41. As a device creator, I want the imported device owned by me, whatever the file says, so that a file can't create devices for someone else.
42. As a device creator, I want the open-device limit, the Firewall feature gate and APK reservation to apply to imported devices exactly as to typed ones, so that import is not a way around them.
43. As a device creator, I want the import draft kept out of the URL when moving from the Devices page to the create page, so that file contents don't end up in browser history or logs.
44. As a device creator, I want the import draft discarded once the create page has read it, so that reloading or going back later doesn't refill the form unexpectedly.
45. As a user moving between instances, I want a file exported on one Rebroid instance to import on another, so that I can move device setups between hosts.
46. As a user sharing setups, I want to send someone a definition file that fills their create form, so that they can set up the same device in their own account.
47. As an operator, I want the import and export steps described in the user guide, so that users can find the feature without asking me.

## Implementation Decisions

- **The format.** A YAML document in the same shape as automation definitions: `apiVersion: rebroid.io/device/v1`, `kind: ManagedDevice`, `metadata.name`, and a `spec` with these optional sections:
  - `runtime`: `image`, `args`, `resources.memoryMb`, `resources.cpus`
  - `apk`: `package`, `sha256`, `fileName`
  - `network`: `firewall`, `allowInternet`, `allowCidrs`
  - `session`: `idleTimeout`, a duration such as `30s`, `15m` or `2h`, or `never` for the stored `-1`

  This shape came from the design discussion:

  ```yaml
  apiVersion: rebroid.io/device/v1
  kind: ManagedDevice
  metadata:
    name: Signal
  spec:
    runtime:
      image: redroid/redroid:14.0.0-latest
      args: "androidboot.redroid_width=1080"
      resources: { memoryMb: 2048, cpus: 2 }
    apk:
      package: org.thoughtcrime.securesms
      sha256: 3f9a…
      fileName: Signal-7.21.apk
    network:
      firewall: true
      allowInternet: false
      allowCidrs: [10.20.0.0/16]
    session:
      idleTimeout: 15m
  ```

- **One device per file.** A file with several documents is rejected.
- **Not in the file:** owner, runtime state, profiles (mode, name, saved profiles), APK storage path and id, icon, removal and transport settings, ADB port, and the managed GPU arguments that come from the host rendering setting.
- **The image** is exported as stored, not resolved against the registry setting.
- **A device definition module in the web app** holds all format knowledge. It is a pure module with three operations:
  - **parse:** YAML text → a definition, or an error that names the document path. It enforces a size cap and a YAML alias limit, and requires exactly one document with the expected `apiVersion` and `kind`. Unknown keys are rejected. Values are not range-checked here: the form does that.
  - **serialize:** a device's stored detail plus its APK hash → YAML text.
  - **toCreateFormValues:** a definition, the create form defaults, the user's field permissions and whether the image is a ReDroid image → the create form values, plus a list of file values that were not applied, each with its reason. Runtime arguments for ReDroid images are split into display profile, custom dimensions and extra arguments with the existing display-from-arguments helper the manage page uses.
- **The module stays in the web app**, not the shared core package, because the web app is its only consumer.
- **No orchestrator changes.** Import ends in the existing create action. Export uses existing device detail and APK reads.
- **Export endpoint.** A BFF route handler returns the YAML as an attachment named after the device. It reads stored state only and requires the same access as reading the device's detail. It never writes.
- **Import entry points:**
  - **Import from file** next to **Add device** on the Devices page. It reads the file in the browser, stores the parsed draft in session storage under a one-time key, and navigates to the create device page with that key as a search parameter. The create page reads the draft once and removes it. File contents never go into the URL.
  - **Import from file** on the create device page refills the form in place.
- **Create form.** It accepts initial values and an import notice. The notice names the source file, lists values that were not applied and why, names an expected APK that wasn't found, and asks the user to review runtime arguments and network settings.
- **APK matching.** The draft's `sha256` goes through the existing BFF APK lookup, which covers APKs the user can see. A match is selected exactly as the existing `apk` search parameter selects one. With no match the APK row stays empty and the notice names the expected file and package.
- **Server checks are unchanged.** Image access, the Firewall feature gate, the open-device limit reservation, per-owner name uniqueness and APK reservation apply because import submits through the normal create action.

## Testing Decisions

- **A good test** goes in through the definition module's operations and checks only what comes out: text in → definition or error, device detail in → text, definition plus permissions in → form values plus the not-applied list. It must not assert on the YAML library's internals, intermediate objects or private helpers.
- **The main seam is the device definition module.** Cover:
  - parse: valid files, each section optional, wrong `apiVersion` or `kind`, several documents, unknown keys with their path, invalid YAML, the size cap and the alias limit, duration parsing including `never`
  - serialize: every exported field, the excluded fields, managed GPU arguments removed, the image kept unresolved, `-1` written as `never`
  - toCreateFormValues: defaults for missing sections, ReDroid argument splitting (preset profile, custom dimensions, extra arguments), non-ReDroid arguments, each permission-locked field reported as not applied with its reason
  - a round trip: serialize, then parse, then toCreateFormValues gives the device's original configuration
- **UI tests stay thin:**
  - one create form test checks that initial values and the import notice render;
  - one export route handler test checks the attachment response and the access check.
- **Prior art:**
  - the automation definition normalizer spec in the orchestrator, for table-style parse and validation tests of a YAML definition;
  - the create form model spec and the display values spec in the web app, for pure form-model tests;
  - the create form component spec, for the thin form test;
  - the APK lookup route spec, for the route handler test.

## Out of Scope

- Updating existing devices from a file (declarative apply).
- Creating a device without going through the create device page.
- Several devices per file, and bulk export or import.
- Carrying APK binaries, icons or profile data, and APK download URLs in the file.
- Host-wide settings such as GPU rendering mode or the image registry.
- A server-side template library. Files are the only storage.
- Automations in device files. Automations stay a separate entity with their own YAML.
- Building clone on top of export and import.

## Further Notes

- The user guide gets a short section on exporting and importing devices.
- Today's clone does not copy the network policy. Export followed by import does, so a later change could build clone on this module.
- The design discussion is also in the research note on device definition YAML.

## Comments

Implemented on branch `worktree-agent-a7e22623d43145b2f` (tickets 01-06 resolved). Notes and deviations:

- **APK matching** uses the BFF APK choices (`/api/bff/apks`, own and shared APKs, needs create permission) and selects the match with `/api/bff/apks?id=`, the same selection read as the `apk` search parameter. `/api/apks/lookup` was not used: it needs upload permission, is rate-limited and covers only the user's own uploads, which would miss shared APKs (story 36).
- **Session storage draft** holds the validated file text and name rather than the parsed object; the create page parses it again so the stored value gets the same size, alias and schema checks.
- **Export route** is `/api/bff/devices/[id]/definition`; the file is named `<name>.rebroid.yaml`. On the device detail page, Export sits in the Configuration page's actions menu.
- **Format leniency:** `metadata` and `metadata.name` are optional too (a missing name leaves the form's empty name). Durations accept combinations such as `1h30m`; a bare number is rejected.
- **Not applied list** omits file values that equal the form default (for example `firewall: true` for a user without internet permission).
- The definition module stays in `features/applications/definition` as the spec says; the export route imports `serializeDeviceDefinition` from there. A review suggested moving parse/serialize to `shared/`, which would split the module; left as is.
- Not verified in a running browser: no dev stack could be started from the worktree without copying `.env` files. Covered by unit, route and component tests.

