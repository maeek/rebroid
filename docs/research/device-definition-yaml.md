# Device definition YAML: export and import

Status: proposal, not implemented.

Export a managed device's configuration as a YAML file. Import such a file by opening the **create device** page with every field filled in from it. The user reviews the form and presses **Create** as usual. Neither direction covers the APK file, the icon or profile data.

## Goals

- Keep device setups in files, in git or elsewhere outside Rebroid.
- Move a device setup between Rebroid instances or users.
- Reuse the create page for import, so its validation, permission gating and server checks apply without a second code path.

## Non-goals

- Updating existing devices. Import only fills the create form.
- Creating a device without going through the create page.
- Several devices per file, and bulk export or import.
- Carrying APK binaries, icons or profile data, or downloading APKs from a URL.
- Host-wide settings such as GPU rendering mode or the image registry.
- A server-side template library. Definitions live in files the user keeps.
- Automations in the same file. They keep their own YAML and import path.

## Format

Same document shape as automations (`apiVersion`, `kind`, `metadata`, `spec`). One device per file.

```yaml
apiVersion: rebroid.io/device/v1
kind: ManagedDevice
metadata:
  name: Signal
spec:
  runtime:
    image: redroid/redroid:14.0.0-latest
    args: "androidboot.redroid_width=1080"
    resources:
      memoryMb: 2048
      cpus: 2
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

### Field mapping

| YAML | Stored column | Create form field |
| --- | --- | --- |
| `metadata.name` | `name` | `name` |
| `spec.runtime.image` | `containerImage` | `containerImage` |
| `spec.runtime.args` | `containerArgs` | Split into the display profile (`redroidDisplayProfileId` or the custom width, height and DPI) and `redroidExtraArgs` for ReDroid images, otherwise `customContainerArgs`. Uses the same inverse the manage page uses (`getRedroidDisplayDimensionsFromArgs`). |
| `spec.runtime.resources.memoryMb` | `memoryLimitMb` | `memoryLimitMb` |
| `spec.runtime.resources.cpus` | `cpuLimitCpus` | `cpuLimitCpus` |
| `spec.apk.*` | `apkPackageName`, `apkOriginalName`, `uploaded_apks.sha256` | Selected APK, see [APK matching](#apk-matching). |
| `spec.network.firewall` | `networkPolicyEnabled` | `networkPolicyEnabled` |
| `spec.network.allowInternet` | `networkPolicyAllowInternet` | `networkPolicyAllowInternet` |
| `spec.network.allowCidrs` | `networkPolicyAllowCidrs` | `networkPolicyAllowCidrs` |
| `spec.session.idleTimeout` | `inactivityTimeoutSeconds` | `inactivityTimeoutSeconds`. Duration (`30s`, `15m`, `2h`) or `never` (`-1`). |

Every section is optional. A missing value keeps the create form's default (`getInitialCreateAppFormValues`).

### Not exported

- Runtime state: id, status, lifecycle stage, status messages, failure, container id and name, network and volume names, `appliedRendering`, `recreateContainerOnNextStart`, firewall revision, status and applied time, timestamps.
- Ownership: `ownerUserId`. The device belongs to whoever creates it.
- Files: `apkFilePath`, `uploadedApkId`, icon data.
- Profiles: `profileMode`, `profileName`, `savedProfilesJson`. Profiles are tied to one device's volumes, so they would not carry over.
- Values not chosen at creation: `removeDataOnRemoval`, `adbPort`, `scrcpyTransport`.
- Managed GPU args, which come from the host rendering setting (`stripManagedRedroidGpuArgs`).

## Import flow

1. **Pick a file.** Entry points:
   - **Import from file** next to **Add device** on the Devices page. It opens a file picker and then the create page.
   - **Import from file** on the create page itself. It refills the form in place.
2. **Parse in the browser.** Cap the file size, limit YAML aliases (`maxAliasCount`), and require exactly one document with the expected `apiVersion` and `kind`. A file that fails here shows an error Notice and leaves the form unchanged. Values are not range-checked at this step: the form does that.
3. **Hand over to the create page.** From the Devices page, keep the parsed draft in `sessionStorage` under a one-time key and navigate to `/devices/new?kind=managed&import=<key>`. The page reads the draft once and deletes it. The draft never goes into the URL.
4. **Fill the form.** Map each value into `CreateAppFormValues` as in the table. A Notice says the form was filled from `<file name>`, and asks the user to review runtime arguments and network settings before creating.
5. **Validate through the form.** Imported values go through the same checks as typed ones:
   - Client checks show field errors right away (name length, display dimensions, limits).
   - Fields the user's permissions lock (`canChangeBaseImage`, `canChangeContainerArgs`, `canChangeResources`, `canChangeSessionLimit`, `canConfigureEgress`, `canUseInternet`) keep their defaults. The Notice lists each file value that was not applied and why.
   - **Create** runs the existing server path: image access, the Firewall feature gate, the open-device limit, per-owner name uniqueness and APK reservation. A duplicate name, for example, comes back as the usual create error.

Nothing is created until the user presses **Create**.

## APK matching

1. Look up `spec.apk.sha256` through the existing BFF route `app/api/apks/lookup` (orchestrator `GET apk-uploads/lookup`, APKs the user can see). On a match, select that APK in the form, as the `apk` search parameter does today.
2. No match: leave the APK row empty and say in the Notice which APK the file expects (`fileName`, `package`). The user picks or uploads one with the form's existing APK controls, or creates the device without one.

`spec.apk` never holds a URL. Downloading from a URL in an untrusted file would open SSRF and supply-chain risks.

## Export

- **Export** in the device row menu and on the device detail page downloads `<name>.rebroid.yaml`.
- It reads stored state only, following the managed-app read invariant, and needs the same access as reading the device's detail.
- It is a BFF route handler that builds the file from the device detail and the APK's `sha256`.

## Code placement

Everything is in `apps/web`. The orchestrator needs no change: import ends in the existing create action, and export reads existing endpoints.

- `features/applications/definition/`:
  - definition types, `apiVersion` and `kind` constants
  - parser (YAML text → definition, with limits) and serializer (device detail → YAML text)
  - mapper (definition → `CreateAppFormValues`, plus the list of values that were not applied)
  - co-located specs for each
- Create page: read the `import` draft key in `pages/create-app/page-entry.tsx` and pass initial values to `create-app-form.tsx`. Add the **Import from file** button and the Notice.
- Devices page: the **Import from file** action next to **Add device**.
- `app/api/devices/[id]/definition/route.ts`: the export download.
- `docs/user-guide.md`: a short section on exporting and importing devices.

The definition lives in `apps/web` rather than `@rebroid/core` because the web app is its only consumer.

## Related

- `clone()` in `android-apps-configuration.service.ts` copies resources, args and the APK but not the network policy. Export followed by import carries the network policy as well.

## Decisions

- Import fills the create page. It never creates or updates a device by itself.
- One device per file.
- Profiles are not part of the definition.
- Files are the only storage. Rebroid keeps no server-side template library.
- Automations stay a separate entity with their own YAML. A device file holds only a `kind: ManagedDevice` document.
