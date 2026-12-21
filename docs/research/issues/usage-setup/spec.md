# Usage setup and detected feature support

Status: ready-for-agent

## Problem Statement

A fresh Rebroid install turns on almost everything by default. An admin who only wants to run virtual machines still sees Android devices, Docker pages and image builds in navigation, search and the New chooser. An admin who only wants Docker containers sees Android setup pages they will never use. Nothing asks what the install is for.

There's also no flag for Docker. The Docker pages (containers, images, networks, volumes, maintenance) can't be hidden, and Android can't be turned off on its own. The only Android-specific flag covers External devices.

Many feature flags also depend on what the deployment provides, such as a socket, a sidecar or a configured URL. Today a feature counts as supported if a config value is set. Rebroid doesn't check whether the thing behind it exists. The Docker socket path always has a default, so Docker always counts as supported, even when no socket is mounted. The admin gets no clear message saying what is missing.

## Solution

After the initial administrator changes (or skips changing) the bootstrap password, Rebroid shows a **usage setup** screen. It has three tiles, and the admin can select more than one: **Android**, **Docker** and **Virtual machines**. The selection sets the matching feature flags. The screen shows once per fresh install and can't be skipped. The admin can change everything later in Administration → System → Features.

Two new flags back the tiles:

- **`feature.docker`** gates the Docker administration pages and their APIs: Docker overview, Containers, Images, Networks, Volumes, Docker maintenance and image pulls. Image builds already have `feature.image-builder`, which now depends on it. Egress gateways, the firewall, the Registry and workflows stay visible. They keep using the Docker engine in the background and serve VMs too.
- **`feature.android`** depends on `feature.docker`. It gates only what is purely Android: creating, starting and opening **Managed devices**, attaching and opening **External devices**, the Android administration group and Android targets in automations. Turning it off stops every running Managed device and removes its containers and networks. It detaches External devices and keeps profiles and device records.

Feature support becomes detected, not just configured. At startup, the orchestrator checks what each feature needs, for example that the Docker socket exists and the engine answers. It checks again periodically and on request. It reports a support status with a readable message for each feature. The usage setup tiles and the Features page show that status. A tile whose backend is missing is disabled and says what isn't configured.

## User Stories

### Usage setup

1. As the initial administrator, I want to choose what I'll use Rebroid for right after setting my password, so that the console only shows what I need.
2. As the initial administrator, I want to select several tiles at once, so that an install can serve both Android devices and virtual machines.
3. As the initial administrator, I want the screen to appear after I skip the password change too, so that skipping doesn't skip the choice.
4. As the initial administrator, I want the screen to appear after MFA setup when my account policy requires MFA, so that the setup steps come in one order.
5. As the initial administrator, I want available tiles for the current defaults (Android and Docker) pre-selected, so that pressing Continue keeps today's behaviour.
6. As the initial administrator, I want the Android tile to select Docker as well, so that I can't pick a combination that doesn't work.
7. As the initial administrator, I want clearing Docker to clear Android too, with the tile saying why, so that the dependency is visible.
8. As the initial administrator, I want Continue disabled until at least one tile is selected, so that I don't end up with an empty console.
9. As the initial administrator, I want the Docker tile disabled with a message when no Docker socket is mounted, so that I know what to fix in my deployment.
10. As the initial administrator, I want a different message when the socket exists but the engine doesn't answer, so that I can tell a missing mount from a stopped daemon.
11. As the initial administrator, I want the Android tile disabled while Docker is unavailable, with a message that it needs Docker, so that I don't select something that can't run.
12. As the initial administrator, I want a "Check again" action, so that I can fix the mount or start the daemon and retry without reloading the page.
13. As the initial administrator, I want the Virtual machines tile to stay selectable without a local libvirt host, with a note that hosts can be added later, so that I can manage only remote hosts.
14. As the initial administrator, I want each tile to say in one line what it turns on, so that I understand the choice without reading documentation.
15. As the initial administrator on a phone, I want the tiles stacked and easy to tap, so that I can finish setup from a mobile browser.
16. As a keyboard or screen reader user, I want each tile to act as a checkbox with its state announced, so that I can make the choice without a mouse.
17. As the initial administrator, I want to land on the console home after Continue, with navigation already matching my choice, so that I can start right away.
18. As the initial administrator, I want a clear error if saving fails, so that I can retry without losing my selection.
19. As an admin upgrading an existing install, I want no usage setup screen, so that my current flags stay as they are.
20. As an admin restoring a backup on a fresh install, I want the restored settings to decide the flags and skip the usage setup, so that the restored instance matches its source.
21. As an admin, I want changing any flag on the Features page to count as finishing the usage setup, so that the screen never appears after I've configured features by hand.
22. As any user other than the initial administrator, I never want to see the usage setup screen, so that setup stays an administrator task.

### Docker flag

23. As an admin who turned Docker off, I want the Docker administration group and its pages gone from navigation, search and shortcuts, so that the console has no dead entry points.
24. As an admin who turned Docker off, I want direct links to Docker pages to show not-found, so that bookmarks don't expose disabled pages.
25. As an admin who turned Docker off, I want the Docker administration APIs to refuse with `feature_disabled`, so that API clients get the same answer as the UI.
26. As an admin, I want turning Docker off to also turn off Android, image builds and External devices, with a confirmation that lists them, so that I'm not surprised by the cascade.
27. As an admin, I want egress gateways and the firewall to keep working with Docker off, so that VMs can still use them.
28. As an admin, I want the Docker engine's health to stay on the Services page while something still uses it, so that I can see engine problems that affect egress gateways or sidecars.

### Android flag

29. As an admin who turned Android off, I want Managed and External devices hidden from the Machines list, so that users only see the kinds that are on.
30. As an admin who turned Android off, I want the Android and External device options gone from the New chooser and the Connect device shortcut, so that nobody can create or attach a device.
31. As an admin who turned Android off, I want the Android administration group hidden (Android defaults, sessions, viewer defaults, External devices), so that its settings don't clutter navigation.
32. As an admin who turned Android off, I want device pages and device viewers to show not-found, so that old links can't open a device.
33. As an admin, I want turning Android off to stop every running Managed device, so that nothing Android keeps using resources.
34. As an admin, I want turning Android off to remove the devices' containers and networks while keeping their profiles and records, so that I free resources without losing data.
35. As an admin, I want turning Android off to detach External devices and end their viewer sessions while keeping enrollments, so that I can attach them again later.
36. As an admin, I want a confirmation before turning Android off that says how many devices will be stopped or detached, so that I can back out.
37. As an admin, I want the Features page to show Android as "Turning off" while devices are being stopped, and as failed with a Retry action if a step fails, so that I know when teardown is done.
38. As an admin, I want teardown to resume after an orchestrator restart, so that a crash mid-teardown doesn't leave devices running.
39. As an admin who turns Android back on, I want devices listed as stopped and startable from their saved configuration and profiles, so that I can bring back only the ones I need.
40. As a user, I want automation runs that target an Android device to be cancelled with a clear reason when Android is turned off, so that the run history shows why they stopped.
41. As a user, I want scheduled triggers that target Android devices to be skipped with a recorded reason while Android is off, so that schedules don't fail silently.
42. As a user, I want Android devices left out of automation target pickers while Android is off, so that I can't build a workflow that can't run.
43. As a user, I want workflows, the Registry, AI and OCR to stay available with Android off, so that I can use them with virtual machines.

### Detected support

44. As an admin, I want every feature that needs something from the deployment to report whether that thing exists, so that I know why a feature is unavailable.
45. As an admin, I want the Features page to show the detected reason ("Docker socket not found", "Firewall agent socket not found", "OCR URL not configured"), so that I don't have to read logs.
46. As an admin, I want a short engine outage to show as "not responding" without hiding pages or stopping devices, so that a daemon restart doesn't change my console.
47. As an admin, I want a socket that appears after startup, such as a daemon started later, to be picked up without restarting Rebroid, so that I don't have to restart the stack.
48. As an operator, I want the orchestrator log to list each feature's detected support at startup, so that I can check a deployment from its logs.
49. As an API client, I want the feature manifest to include each feature's support status and message, so that tooling can explain unavailable features too.

## Implementation Decisions

### Feature support detection

- `supportConfigKey` is replaced by **support probes**. The feature flags module declares a support-probe contract next to the disable-blocker contract. Owning modules register probes, so the feature flags module imports no Docker, firewall, OCR or ADB code.
- A probe returns a **support status**:
  - `available`: the deployment provides the feature and it answers.
  - `not_configured`: a required config value is empty.
  - `missing`: a configured socket or path doesn't exist.
  - `unreachable`: it exists but didn't answer within the probe deadline.

  Each status comes with a short message for people. Messages carry no secrets and no raw upstream errors.
- `supported` stays in the manifest. It is true for `available` and `unreachable`, and false for `not_configured` and `missing`. Only `supported` affects `effective` and `assertEnabled`. Reachability never hides pages or triggers teardown, so a daemon restart doesn't flap the console.
- Probes run once during startup with a short overall deadline. A probe that times out reports `unreachable`, not unsupported. After that they run periodically (about once a minute) and on request through a new admin endpoint that refreshes support and returns the manifest. A change in any support status notifies feature subscribers the same way a flag change does. The settings revision doesn't change.
- Startup logs one line per probed feature with its status.
- Probes in this change:
  - **Docker** (`feature.docker`): the configured socket path exists and is a socket, and the engine answers a ping.
  - **Android** (`feature.android`): no probe of its own. It is unsupported while Docker is unsupported (through the dependency rule below). Runtime suitability problems, such as missing binder devices or Docker Desktop, appear as a note in the support message, not as unsupported.
  - **Firewall and egress gateways**: the firewall agent socket is configured and exists.
  - **OCR**: the sidecar URL is configured. Reachability comes from the existing OCR health probe.
  - **External devices**: the ADB broker is configured. Reachability comes from the broker.
  - **Virtual machines**: always supported. The message notes when the local libvirt host is off or its socket is missing. Remote hosts are still added in the UI.
- A feature is `effective` only when it is enabled, supported and synchronized, and every dependency is effective.
- The Features page drops its hard-coded list of optional-service features and shows the reported status and message instead.

### Flag registry changes

- New owner `docker`.
- **`feature.docker`**:
  - runtime control
  - owner `docker`
  - default on
  - disable policy `block_new`
  - Docker support probe
  - Description: Docker administration pages for containers, images, networks and volumes, maintenance and image pulls.
- **`feature.android`**:
  - runtime control
  - owner `android-apps`
  - default on
  - disable policy `stop_active`
  - depends on `feature.docker`
  - Description: Managed devices, External devices and Android administration.
- `feature.image-builder` gains a dependency on `feature.docker`.
- `feature.external-devices` gains a dependency on `feature.android`.
- `feature.display-webrtc`, `feature.display-virtual`, `feature.workflows`, `feature.ai`, `feature.ocr`, `feature.resource-quota`, `feature.firewall` and `feature.egress-gateways` keep their current dependencies.
- Stored settings that lack the new flags normalize them to their defaults (on), unless a dependency is stored off. This is the existing rule for features added after settings were stored. Upgraded installs keep their current behaviour.
- The existing cascade adds dependents when an admin turns something off. Turning Docker off turns off Android, image builds and External devices in one update, and their disable handlers run.

### Guards

- **`feature.docker`** is required on:
  - Docker maintenance endpoints for containers, images, networks, volumes and prune
  - Docker operation-limit settings
  - Container image pulls
  - The image builder endpoints, through their existing flag and its new dependency
- **`feature.android`** is required on:
  - Managed device endpoints: list, detail, create, lifecycle, runtime, snapshots, network and viewer
  - External device endpoints, alongside `feature.external-devices`
  - The display sidecar administration endpoint
  - Android runtime default settings
- Automation target resolution asserts `feature.android` for Android targets during preparation, beside the existing account and target reauthorization. Runs already admitted are cancelled during teardown and keep their run and event identity and order. Scheduled triggers for Android targets are skipped with the reason `feature_disabled`.
- Open-machine admission refuses Android starts and attachments while Android isn't effective. The per-owner limit still counts VMs.
- Health: Docker engine health stays on the Services page. Runtime suitability and display health count toward the top-level status only while Android is effective.
- Web: the Docker administration group carries `feature.docker`, and the Android administration group carries `feature.android`, with External devices keeping its own flag too. The Machines kind registry, the New chooser, workspace search, the Connect device provider and overview widgets filter Android and External kinds by `feature.android`. Docker routes, device routes and device viewer routes call not-found when their feature is off, as the existing feature-gated routes do. The Registry isn't gated. Its install-to-device actions hide while Android is off.

### Android teardown

- The feature flags module gains a **feature shutdown handler** contract. Owning modules register a handler for a feature whose policy is `stop_active`. A handler:
  - can report its impact (running Managed devices and attached External devices) for the confirmation dialog
  - runs teardown for a given settings revision with an abort signal
- Turning Android off commits the flag first. From then on it isn't effective, so all new Android work is refused at once. The state shows sync `pending` until the handler finishes, then `applied`, or `failed` with the error code.
- A newer revision that turns Android back on aborts a running teardown. Teardown is idempotent. It runs again on orchestrator startup while Android is stored off and teardown hasn't been marked applied for that revision, and from a new admin "retry synchronization" endpoint for a feature.
- The Android handler lives in the Android domain and goes through its lifecycle facade. For each Managed device, under the device's reservation and runtime identity:
  1. Drain or cancel admitted work.
  2. End viewer sessions and revoke viewer grants.
  3. Stop the device.
  4. Remove the runtime container.
  5. Remove Rebroid-owned per-device networks, and their firewall and egress routes through the per-app policy gate.

  It keeps every profile volume and the device record. External devices are detached through the current verified attachment, their viewer sessions end, and their enrollments stay. The display sidecar releases each consumer's transport as it does today.
- A new endpoint returns the combined impact of a proposed set of flag changes, cascade included. The Features page shows it in the confirmation dialog when an admin turns Android or Docker off.
- Turning Android back on doesn't start any device. Start recreates the runtime from the stored configuration and the existing profile.

### Usage setup

- Orchestrator settings gain a **setup** section holding the usage setup status (`pending` or `done`), plus when it finished and who finished it. Fresh defaults are `pending`. A stored settings document without the section normalizes to `done`, so upgrades and restored older backups skip the screen. The settings migration rules in CONTRIBUTING apply.
- The feature flags module exposes usage setup through the same service:
  - **Read**: returns the status, the flag revision and the three options (`android`, `docker`, `virtual-machines`). Each option lists its flags, its support status and message, and whether it is selectable.
  - **Apply**: takes a selection and the flag revision. It sets `feature.android`, `feature.docker` and `feature.virtual-machines` to match the selection, leaves the other flags alone, and marks setup done in the same serialized flag operation.
  - The server enforces the rules:
    - The selection can't be empty (`usage_selection_empty`).
    - Android needs Docker (`feature_dependency_conflict`).
    - An unsupported option can't be selected (`feature_unsupported`).
    - Setup can run only once (`usage_setup_completed`).
- Any Features page update also marks usage setup done.
- Web:
  - **Who sees it**: only the initial administrator (the existing setup-administrator rule: a platform admin who is the only account). Platform admin authorization applies, and the BFF proxies the calls.
  - **Routing**: a pure routing function decides the redirect, ordered after the required password change and MFA setup. It runs only while usage setup is `pending`.
  - **Page**: a new account setup route. Its layout reuses the required password change screen's auth panel.
  - **Tiles**: checkbox-card semantics, stacked on mobile.
  - **Messages**: errors use the standard Notice. Tile copy states behaviour only, in English and Polish.
  - **Check again**: calls the support refresh.
  - **Continue**: the primary button. On success it replaces the route with the landing page and refreshes, so that the feature flag manifest reloads.
- New error codes are added to the shared error code list, the orchestrator contracts and the web error messages in both languages.

### API contract

- The feature manifest state gains `support` (`status` and `message`). Existing fields stay.
- New endpoints, all admin only:
  - refresh feature support
  - retry a feature's synchronization
  - preview disable impact
  - read usage setup
  - apply usage setup
- The orchestrator contracts are regenerated as described in CONTRIBUTING.

## Testing Decisions

- Tests check external behaviour through the highest seam: the manifest, update results and errors, and routing decisions. They don't check private helpers or call order.
- **FeatureFlagsService**, with fake support probes and a fake shutdown handler, is the main orchestrator seam. Prior art is the existing service spec. It covers:
  - support statuses in the manifest
  - startup deadline handling
  - `unreachable` keeping a feature supported
  - effective state requiring effective dependencies
  - refusing to enable an unsupported feature
  - the Docker cascade
  - Android turning non-effective at once with sync `pending`, then `applied` or `failed`
  - re-enabling aborting teardown
  - retry, impact preview, usage setup apply rules, and marking setup done from a Features update

  The Android teardown adapter is covered only through this seam (fake teardown port). It composes lifecycle operations that already have their own tests.
- **Settings normalization**, with the existing feature flag settings spec as prior art: new flags default on, new flags stay off when a dependency is stored off, and the setup section is `pending` when fresh and `done` when absent from stored settings.
- **Controller guard sweep**: one contract test asserts that every Docker maintenance, container image pull, Managed device and External device route requires its feature. Prior art is the egress gateways contract spec.
- **Web routing**: a pure function for the usage setup redirect. Prior art is the password change routing spec.
- **Web page client**: tile states (pre-selection, Android pulling in Docker, a disabled tile with its message, the note on the Virtual machines tile, Continue disabled with nothing selected, an error Notice). Prior art is the required password change page client spec.
- **Web gating**: the existing feature-gated routes spec gains the Docker and device routes, and the navigation config tests gain the two groups.
- Run the owning workspace checks, and `pnpm check` from the root, because the change spans both apps and the contracts.

## Out of Scope

- Container workspaces and Kasm-style desktop streaming (ADR-0009). They will depend on `feature.docker` once they exist.
- Gating the Registry, APK uploads, workflows, AI, OCR, WebRTC or virtual displays by Android.
- Remote Docker hosts or a TCP `DOCKER_HOST`. The probe checks the configured socket path only.
- Showing the usage setup on upgrades or to admins other than the initial administrator.
- Deleting profiles, device records or External device enrollments when Android is turned off.
- Starting devices automatically when Android is turned back on.
- Turning reachability into `unsupported`, or hiding pages during an engine outage.

## Further Notes

- Most runtime flags depend on something the deployment provides, such as a socket, a sidecar or a URL. Detecting that is the point of support probes. A config default (like the Docker socket path) is not proof that the backend exists, so the probe checks the path and the engine at startup, and again later.
- The `deployment` flag control stays unused. These flags remain admin-controlled runtime flags whose availability is detected.
- Runtime invariants from AGENTS.md apply to teardown:
  - Drain admitted work before Stop or Remove.
  - Preserve all profiles.
  - Commit viewer revocation with the change.
  - Bind External device operations to the current verified attachment.
- The Kasm-style direction (ADR-0009) is why Docker is a tile of its own and Android depends on it, and not the other way round.
