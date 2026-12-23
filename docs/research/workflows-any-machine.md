# Workflows on any machine

2026-12-23. Steps 1 to 7, 9, 11 and 12 are built: a person can run or schedule a workflow that starts, stops, waits for, takes and reverts to snapshots of or uses the screen, mouse and keyboard of one of their virtual machines, also from the machine's own page, webhooks, shortcuts and the public API can start one, and a workflow in format v3 declares its machine type. Left are 8 and 10, in this order: finding text on the screen of a virtual machine, and AI. The owner decided that starting a machine is a step, that a run has one machine for now, that a virtual machine needs an owner before a workflow can use it, and that the neutral steps are renamed (decisions 1, 2 and 7), that nobody types on the console during a run and that steps see 1280×800 (decisions 3 and 4), and that webhooks and API tokens start nothing on containers (decision 9). Decision 5 belongs to step 8. Written against the code at 628cb61b9; nothing was run. The decision is in [ADR-0011](../adr/0011-workflow-targets.md). Sizes and times are estimates unless they say measured.

Short paths: `O` is `apps/orchestrator/src`, `W` is `apps/web/src`, `C` is `packages/core/src`.

## In short

- **One engine stays.** Triggers, runs, events, cancellation, inputs, conditions and webhooks know almost nothing about Android. What is Android is the target: how it is found, started, held and operated.
- **A target offers capabilities, a step says which it needs.** The workflow declares its machine type (decided on 2026-12-22), and its steps are checked against it.
- **Each kind brings its own target provider** and registers it, as it already does for scheduled tasks and health checks. Android and virtual machine code never meet.
- **The first step is useful alone:** a workflow starts a virtual machine, waits until it is up, and shuts it down. It needs no screen and nothing from the streaming plan.
- **The VM screen part mostly exists.** `VM_CONSOLE_AUTOMATION` gives screenshots, keys, text, pointer and clipboard over VNC. It is tested and has no user yet.

## What ties workflows to Android today

| Where | What it does |
| --- | --- |
| `O/automations/runner/automation-runner.service.ts` `enqueueRunnable` | Asserts `feature.android` for every run ("Every target is an Android device for now") and has the rules for external devices inline |
| `O/automations/runner/automation-runner-target.service.ts` | 425 lines: profiles, attachments, starting an app, waiting for Android. Asserts `feature.android` again |
| `O/automations/commands/automation-command.types.ts` | Every command gets `app`, `adb`, `display` and `networkPolicy` |
| `C/automation/device-capabilities.ts` | An allowlist of 20 command names, for external devices only. The idea is right, the scope is too small |
| `automation_runs` | One `targetDeviceId`; one active run per `targetDeviceId`. A VM needs host id and UUID |
| `W/server/automations/authorize-execution.ts` | Looks the target up in the Android catalogue |
| `C/automation/definition.ts` | `kind: AndroidAutomation` |

A definition names a type of machine, not a target. The target is chosen when a run, schedule, webhook listener or shortcut is made. That is good and stays.

## Designs compared

**A. One engine, target providers with capabilities (chosen).** The runner asks a registry for the provider of the target's kind. The provider checks ownership, prepares the target and hands back small adapters such as `screen`, `pointer` or `power`. Only what a kind has is there.

**B. One engine per kind.** `virtual-machines` gets its own runs, triggers, webhooks and editor. It would repeat the part of the engine that is not about Android: runner, persistence, services, webhooks, events, definition, conditions, controllers and DTOs are about 11,700 lines without tests. The hard rules (order of events, one active run per target, cancellation, no resume after a restart) would have to be kept right twice.

**C. One `Machine` interface that every kind implements in full.** Start, screenshot, shell and files on one type, with "unsupported" errors for what is missing. This is the merged instance model ADR-0002 rejects. A missing ability would show only when a step fails.

**D. `if (kind === …)` in the runner.** Smallest first change. Today's managed and external split already works this way and shows the price: 18 files of `O/automations` compare the kind, and each new kind would touch most of them.

**Why A wins.** It keeps one copy of the rules that are hard to get right. It adds no shared machine type: a device stays a device, a VM stays a VM, and they only share the contract of "a screen" or "power", which two kinds now need (ADR-0002 allows exactly that). It lets the external device stop being a special case: it becomes a target that offers less. And a step that uses something it did not declare does not compile.

**Not now: steps that name their own machine** ("start VM 1, then tap on phone 2"). It needs several reservations per run, taken in a fixed order, and authorization per step. The port does not prevent it later.

## Target model

### Naming a target

One zod schema in `C/automation/targets.ts`, used by the orchestrator for validation and OpenAPI and by web for its actions:

```ts
{ kind: 'device', id }                        // the Android module says managed or external
{ kind: 'virtual-machine', hostId, uuid }     // uuid in lower case
{ kind: 'container', name, id? }              // a run also sends the id it was picked with
```

`device` is the glossary word for managed and external Android. The options of a kind stay in its branch: profile, start policy and attachment belong to `device` only.

### The provider

A new neutral module `O/workflow-targets` holds the contract and the registry, as `scheduled-tasks` does. Each kind registers from its own folder.

```ts
interface WorkflowTargetProvider<Ref> {
  kind: Ref['kind'];
  /** The feature that must be on. The skip message of a schedule comes from it too. */
  feature: FeatureFlagKey;
  /** Not found unless the owner of the workflow owns the target. */
  find(ref: Ref, ownerUserId: string): Promise<{ name: string; offers: readonly TargetCapability[] }>;
  /** Runs in the transaction that reserves the target. External devices read their attachment here. */
  reserve?(manager: EntityManager, ref: Ref, ownerUserId: string): Promise<ReservedTarget>;
  prepare(input: PrepareTarget<Ref>): Promise<PreparedTarget>;
}

interface PreparedTarget {
  /** Changes when the target is another run of the machine. AI evidence is bound to it. */
  identity(): string;
  /** Values for conditions, such as target.name. */
  context: Record<string, unknown>;
  /** Checks that the target is still the same one, then runs the operation. */
  use<T>(grant: TargetGrant, signal: AbortSignal | undefined, operation: (can: TargetAdapters) => Promise<T>): Promise<T>;
  release?(): Promise<void>;
}
```

What the engine hands to a provider, and what a provider must do:

- **The engine authorizes, not the provider.** `PrepareTarget` carries an `authorize` function that already holds the account, the definition, the API token and the webhook grant. Today's target service calls `AutomationRunAuthorizationService` itself; `android-apps` could not import that after step 5.
- **A provider checks its feature before every operation.** `VirtualMachineLifecycleService.perform` does not: the routes and the scheduled tasks check it for it.
- **`release` may run after the run is already canceled.** `beginCancellation` waits for admitted work and writes `run.canceled`, which frees the target, while `release` runs when the execution unwinds. The next run can start before it, so `release` may touch only what its own run holds. A console lease fits: leases share one connection.
- **The provider supplies the preparation messages.** They are fixed Android texts today ("Checking the app and profile.").

`TargetAdapters` is an interface with optional ports, one per capability. Android's ADB port is one of them, so its commands keep working on it. The neutral module may not import Android, so Android's contract file adds its port to the interface (TypeScript declaration merging).

### Capabilities per kind

"yes" is available to steps in this plan, "–" is not offered.

| Capability | What it is | Managed Android | External Android | Virtual machine | Docker container | Workspace (later) |
| --- | --- | --- | --- | --- | --- | --- |
| `state` | wait for a state, on a container also for its health check | – (1) | – | yes | yes | yes |
| `start`, `stop`, `restart` | power | – (1) | – | yes | yes | yes |
| `snapshots` | create, revert | – | – | yes | – | – |
| `screen` | take a picture | yes | yes | yes | – | yes |
| `pointer` | tap, swipe or drag | yes | yes | yes | – | yes |
| `text` | type text | yes | yes | yes | – | yes |
| `desktop-input` | right and double click, wheel, key combinations, typing a secret by keys | – | – | yes | – | yes |
| `clipboard` | read, write | yes | yes | yes (2) | – | yes |
| `shell`, on containers `exec` | run a command | yes (ADB) | – | – (3) | yes | yes |
| `files` | push, pull, list | yes | – | – (3) | later | later |
| `network` | policy, egress route | yes | – | – | – | later |
| `android` | keys, launch app, panels | yes | yes | – | – | – |
| `android-ui` | text in Android's UI tree | yes | – | – | – | – |
| `android-system` | packages, settings, rotation | yes | – | – | – | – |

1. The "Start app if needed" option stays as it is. A power step for Android can follow later with the same step names.
2. Only while the guest's clipboard agent is connected. This is known only during the run, so the step says it when it fails.
3. Both need the QEMU guest agent, which `@rebroid/libvirt-rpc` cannot call for commands or files. Not in this plan (see Decisions).

The table lives in `C/automation/target-capabilities.ts` as two constants: what each kind offers, and which permission each capability needs on each kind. It replaces `device-capabilities.ts`. This file stays free of zod because browser code reads it; the schema in `targets.ts` is only for the servers.

### How a step declares what it needs

```ts
defineAutomationCommand({
  uses: 'screen.tap',
  needs: ['screen', 'pointer'],
  execute: async (input, { screen, pointer, abortSignal }) => { … },
});
```

- `needs` is required. The type of the second argument follows from it, so a command cannot use an adapter it did not declare.
- `needs: []` means the step touches no target: `flow.stop`, `flow.fail`, `debug.log`, waiting, conditions. The list `commandsWithoutTargetWork` goes away.
- Needs are fixed per command. When a variant needs more, it is another command: `screen.tap` runs anywhere, `mouse.click` with a button needs a desktop.
- `needs` is part of the command list the orchestrator sends, so web has one source for it.
- One pure function `unsupportedSteps(definition, needsOf, offers)` answers for the editor, the picker, admission and preparation. Three rules on values stay with external devices: an explicit package name, no rotation through `viewerCommand`, no raw shell for AI.

### Virtual machines in particular

- **Power is a step, not a run option.** A run never starts a VM by itself. `machine.start` succeeds at once when the machine already runs, which the provider checks: `perform` would send the start to libvirt. This avoids a second start policy, and a workflow that only shuts a machine down needs no exception.
- **Shutdown returns when libvirt accepted it,** not when the machine is off. `machine.waitForState` waits for `running`, `shut-off` or `guest-agent` (the agent in the guest answers). It has its own time limit; Android's 60 seconds do not apply. It must not decide on a snapshot marked stale, stops at once on cancel, and asks the guest agent only every few seconds, because that read is slow. `crashed` counts as shut off, as it does for snapshots. The help text says that `running` does not mean the desktop is ready.
- **Nothing is retried.** When the answer to a power call is lost, the step ends with the outcome `uncertain` and says that it may have run. The outcome and `mayHaveRun` exist.
- **The console lease is taken at the first screen step** and kept until the run ends. A shutdown or a new start by the run itself ends it, and the next screen step takes a new one. When somebody else stops or restarts the machine, the next screen step fails and says so.
- **Identity** is host id, UUID and libvirt's id of the machine's run, which the lease already watches.
- **Power goes through `VirtualMachineLifecycleService.perform`,** as the scheduled tasks do. That brings the queue per machine, the restore guard, the open-machine claim and the activity log.

## Editor and run picker

**Editor**
- A new workflow asks for its type, unless only one is available. It starts with "Wake device" or "Start machine".
- The header shows the type. The machine input changes it while every step works on the new one.
- The step library, YAML completion and AI draft show the steps of that type. A step that does not fit is refused by name.
- Commands without a hand-written form already get one from their schema, so new steps are usable before anyone polishes them.

**Picker.** One shared field for run, test, schedule, webhook listener and shortcut. It lists only machines of the workflow's type. A virtual machine without an owner is shown disabled to administrators. Each kind adds its own options below: profile and start for Android, nothing for a VM.

**Machines without an owner.** A VM that already existed on the host has no owner in Rebroid until somebody sets one. An administrator with only such machines would see an empty picker. They are listed for administrators, disabled, with "This machine has no owner" and a link to set one.

**Links and names.** Run, schedule and shortcut lists each repeat `external ? externalDeviceHref : appResourceHref`. One function from a target to its name, link and artwork replaces them, with a case per kind that the compiler checks.

**Values in conditions.** `device.*` and `targetDeviceId` stay as they are. New keys `target.id`, `target.name` and `target.kind` work on every kind. The list of keys is in `C/automation/metadata.ts`, and a key outside it is refused when saving.

## Existing Android workflows keep working

- **Stored definitions are never rewritten in bulk.** They are upgraded when read, with the mechanism in `common/stored-format.ts`; its list of upgrades for workflows is empty today. `readStoredAutomationDefinition` refuses any `kind` but `AndroidAutomation` before it upgrades, so that check has to move behind the upgrade. Webhook listeners compare a hash of the stored text, so a bulk rewrite would mark every listener as "workflow changed".
- **Format v3 (step 4)** changes `kind: AndroidAutomation` to `kind: Workflow` and gives eight steps that are not about Android neutral names. Six network steps move from `container.` to `android.`, so that `container.` is free for containers:

| Before | After |
| --- | --- |
| `android.wait` | `flow.wait` |
| `android.tapNormalized`, `android.swipeNormalized`, `android.inputText` | `screen.tap`, `screen.swipe`, `screen.typeText` |
| `android.screenshot`, `artifact.saveScreenshot` (same code) | `screen.capture` |
| `android.getClipboard`, `android.setClipboard` | `clipboard.read`, `clipboard.write` |
| `container.network.*` | `android.network.*` |

- `assert.textExists` and `assert.textMissing` become `android.assertTextExists` and `android.assertTextMissing`, because they read Android's UI tree. `android.key`, `android.tap` and `android.swipe` keep their names: key codes and raw pixels mean something only there.
- **Imports and API requests with v2 YAML are upgraded too.** Today only stored definitions pass through the upgrade, and the normalizer refuses any other version. A step without an id gets one made from its name (`android-wait-1`), and other steps may refer to it, so the upgrade fills in ids before it renames. `docs/compatibility.md` promises that exports keep loading, so this is part of the step. The upgrade is a pure function in core, because the YAML editor needs it as well.
- **Saved AI steps** list command names in `capabilities`; the upgrade renames them there too.
- **Names are also compared in code:** the AI lists in `C/automation/ai-run.ts`, the fields that take a secret in `C/automation/command-registry.ts`, and `setEgressGatewayCommand`, which finds the gateways a run needs. A missed one fails silently, so a test checks that every name in these lists is a registered command.
- **Run history** stores the old names. The same table translates them for labels.
- **A run in progress** during an update fails as it does today ("the orchestrator restarted"). Nothing resumes.

## Persistence

All in new migrations. Old rows are not rewritten.

| Table | Change | Step |
| --- | --- | --- |
| `automation_runs` | Add `targetHostId varchar NOT NULL DEFAULT ''`. `targetKind` also takes `virtual-machine`; it has no CHECK. Replace `automation_runs_active_target_unique` with the same partial index on `targetHostId, targetDeviceId` | 1 |
| `automation_triggers` | Add `targetHostId` as above, and `targetKind varchar NULL`. NULL means a device whose kind is read when it runs, as now | 2 |
| `workflow_webhook_listeners` | Add `targetKind varchar NULL` and `targetHostId`; NULL is a device | 3 |
| Web `workflow_shortcuts` | Rebuild with `virtual-machine` and `container` in the CHECK of `target_kind` | 3 |

- For a VM, `targetDeviceId` holds the UUID. An empty host id for devices keeps today's rule exactly: one active run per device. It must be an empty string and not NULL, because SQLite treats NULLs in a unique index as different.
- The code that recognises a conflict compares SQLite's message with the column names. It changes with the index.
- Every query that filters by target also filters by host.
- `automation_run_egress_restores` stays; only Android has it.
- The v0.7.0 and v0.8.0 fixtures must migrate, with an active and a finished run in them.

## Authorization and limits

Every run is still authorized when it is queued, before preparation and again after startup.

- **Ownership.** The owner of the workflow must own the target, for administrators too. A VM without an owner has to be given one first. The provider checks this each time, because the orchestrator knows the owner of a VM. Web then has nothing to look up for a VM.
- **Managed Android keeps today's permissions.** Its screen, input, clipboard and file steps need only `automations:run`. The viewer permissions apply to external devices only. Putting them on managed devices would stop schedules that work today.
- **Saving has no target.** Web checks a definition when it is saved, validated or drafted, and hides steps in the library, all by the fixed `requiredPermissions` of a command. A neutral step has no fixed permission. Without a target the rule is: the account holds the permission on the declared type. The run then checks the real kind.
- **Permissions on a VM.** Web checks `automations:run`, `virtual-machines:view` and what each step needs:

| Capability on a VM | Permission |
| --- | --- |
| `state` | `virtual-machines:view` |
| `start`, `stop`, `restart` | `virtual-machines:start`, `:stop`, `:restart` |
| `screen` | `virtual-machines:open-console` |
| `pointer`, `text`, `desktop-input` | `virtual-machines:control-console`, and `:open-console` |
| `clipboard` | `virtual-machines:sync-console-clipboard`, and `:open-console` |
| `snapshots` | `virtual-machines:manage-snapshots` |

- **Each command that touches a VM is authorized again** just before it runs, as for external devices now.
- **A start reads the limit itself,** through `OWNER_OPEN_DEVICE_LIMIT`, as the scheduled power task does. The answer to an `attach` authorization drops the limit, and `perform` without a limit counts nothing, so reusing that answer would let a workflow start machines past the limit. The same holds for reverting to a running snapshot.
- **The limit is decided by the ledger** inside the start's transaction. Web's own count before a start leaves out virtual machines, so it already disagrees; it goes away.
- **Features.** `feature.workflows` and the feature of the target's kind. With Android off, VM workflows run and Android schedules are skipped with their reason.
- **Activity.** The workflow acts for its owner, so the actor stays the user, with the workflow's name and run id in the details. A new actor kind would need a rebuild of the audit table and says no more.
- **Restore.** Runs are already tracked, and VM changes are refused while a restore waits. A run in that moment fails at its next power step.

What does not change: the order `run.queued`, `run.started` and so on, the sequence per run, terminal states that are never overwritten, waiting for admitted work on cancel, and failing instead of resuming after a restart.

## OCR and AI on any screen

- `AutomationVisionCaptureService` asks the target for a picture and, when it has one, its UI tree, in one call. Today it calls ADB twice. A missing tree is already tolerated.
- `vision.observe` and `vision.locate` then work on a VM without further change.
- New steps for any screen, on top of OCR: `screen.waitForText`, `screen.tapText`, `screen.assertText`. Android's UI tree steps stay beside them. The names differ on purpose: reading a tree is exact, reading pixels is not.
- They are offered only while `feature.ocr` is on.

**AI (step 10).** The rules for evidence do not change: an action cites the latest picture, an action that changes the screen forces a new one, and finishing needs evidence taken after the last action. The fingerprint comes from `identity()` instead of a tuple of container fields. Per kind there is one agent profile: prompt, kinds of screen, default tools. The action list is built from what the target offers, so a VM gets click, drag, wheel and key combinations and no `launch_app`. A VM offers no raw shell. When no tool matches the goal, only the default tools are offered; today all granted ones are, including deleting files. Pictures for the model are shrunk to 720 pixels, which may be too small for desktop text: measure with real desktops first.

## What stays Android only

Packages, Android settings, ADB shell, key codes, quick settings and panels, rotation, UI tree steps, profiles, files in shared storage, network policy and egress routes, and recording steps from the viewer. Recording on a VM console is possible later; it needs its own mapping for mouse and keyboard.

## What gets deleted

- `C/automation/device-capabilities.ts`, and in web `externalPermission`, `allowsExternalCommand` and the `external` parameter of four helpers.
- Both `feature.android` assertions in the runner, and the Android message in the schedule code.
- `commandsWithoutTargetWork`, and the exception for `android.wait` on external devices. A device lost during a wait is then noticed at the next step or at the end of the run, where the attachment is checked anyway.
- The external branches in run requests, triggers, webhooks, trials and AI services; they move into one provider.
- `EXTERNAL_ATTACHMENT_RESERVATION` as an import of automation persistence.
- One of two identical screenshot steps, and the copies in eight files of the literal `v2` and `AndroidAutomation` strings.
- Guessing a kind from fields (`'storage' in app`), and the lookup that tries Android first and external on a 404.
- Web's quota count before a start.
- The comment on `VM_CONSOLE_AUTOMATION` that asks not to delete it, and its export: its user sits in the same module.

## Steps

Every step lands alone, leaves the app working and brings its tests, both languages, the user guide and the regenerated contracts. No step needs a new dependency.

**1. Power a virtual machine from a workflow** (large, three commits)
- a. `O/workflow-targets` with contract and registry. The runner picks the provider by kind. The Android provider wraps today's service and stays in `automations` until step 5. No change to see. Four specs build the runner services by hand, so their setup changes; no expectation does.
- b. Migration, target schema in core, VM provider with `state`, `start`, `stop` and `restart`, authorization by kind. Steps `machine.start`, `machine.shutdown`, `machine.forceOff`, `machine.restart`, `machine.waitForState`. Until step 5, a command that declares nothing counts as Android's, so `android.wait`, `debug.log`, `flow.stop` and `flow.fail` declare `needs: []` here; otherwise a VM workflow could not even wait. The runner builds Android's adapters for every step today, and conditions read Android's app; both move behind the provider.
- c. Web: the picker for test and manual runs offers virtual machines, the steps form a group "Power", and run pages name and link the VM. The run mappers send `targetKind` only for `external`, so a VM's run would appear as a managed device: they must send every kind.
- Tests: start at the limit is refused by the ledger; a lost answer is `uncertain` and not repeated; cancel during a wait; a second run on the same VM is refused and one on the same UUID on another host is not; Android off and VMs on; another person's VM is not found; a start past the limit is refused also when the run was authorized as an attach; VMs turned off during a run stop its next power step; fixtures migrate.

**2. Schedule it** (small, after 1; built). Host and kind on triggers, the shared picker in the schedule form, a skip message per kind. `normalizeConfig` turns a missing start policy into "start if needed", which a VM does not have, so the policy becomes optional and is left out for VMs. The check that the target did not change while editing also compares the host. This gives owners what only administrators have today as a scheduled task; those tasks stay.

**3. Webhooks, shortcuts and the public API** (medium, after 2; built). The API takes `target` beside `targetDeviceId`, which keeps working, and lists the caller's virtual machines so that a target can be found. A shortcut's "open the viewer when done" opens the VM's console page; the check of the container's runtime behind it stays with managed devices. What differs from the first plan:
- Shortcuts also run workflows on containers, because a signed-in administrator starts them. Webhooks and API tokens do not (decision 9).
- A token has two scopes of its own for virtual machines. `virtual-machines:read` lists them. `virtual-machines:use` is needed besides the scope of the operation. Tokens made earlier have neither.
- A listener keeps the kind and the host of its machine in two columns, so an older version cannot take a virtual machine for a device: going back removes such listeners.
- An outside caller gets the same answer for a machine that is gone, belongs to somebody else or never existed. The reason a delivery started no run is kept for the owner.

**4. Format v3 with neutral step names** (medium, no dependency; built). As described above. It also adds the machine type as a required input. It should land before the first release that contains step 1, so that no released VM workflow says `AndroidAutomation`.

**5. Capabilities replace the external allowlist** (medium, after 1; easier after 4; built). `needs` on every command, typed adapters, the Android provider moves into `android-apps`, most deletions. Android's commands and its egress routes stay in `automations` and use Android's contract; the runner, persistence and triggers no longer do. To see: the save screenshot step works on connected phones, and the library says what each step runs on.

**6. Make the console lease safe for steps** (small, no dependency; built)
- A picture after an input waits for a newer frame, with a short limit. Today it can return the old one on a quiet screen.
- Refuse pointer steps on a machine without a tablet pointer.
- Queue pointer events with keys, and release held buttons on abort.
- Ask for at most about five frames a second, because decoding runs on the main thread. Measure event-loop delay with a moving picture. Above 20 ms p99, move decoding to a worker thread first, as the streaming plan asks.

Measured on 2026-12-23 on an Apple silicon Mac that was busy with other work: a fake VNC server in another process, a full 1280×800 picture that changes at five frames a second, and one screenshot a second. The event-loop delay at p99 was 13.4 ms with Raw and 13.1 ms with ZRLE, and with four consoles at once 14.2 and 14.8 ms. The sampling interval of 10 ms is part of these numbers; an idle process shows 11.9 ms. Decoding therefore stays on the main thread. A slower host was not measured.

**7. See and operate a VM's screen** (medium, after 4, 5 and 6; built). `screen`, `pointer`, `text`, `desktop-input` and `clipboard` for VMs. New steps `mouse.click`, `mouse.scroll`, `keyboard.press`. The run checks first that the console is set up and says what is missing. As built:

- The console is held from the first step that needs it until the run ends, also while the machine is off. Text for the guest's clipboard from viewers is dropped too.
- Text is typed by keys only. Pasting a character without a key would use the clipboard without its permission.
- An owner change or a revoked account ends the console at once, also in the middle of a long text. Administrators can stop the run from the console.
- The vision steps stay off virtual machines until step 8, because their prompts describe an Android screen.
- Known limits: a restart by somebody else is not noticed, because the machine and its VNC connection stay the same. Step 10 must not take a picture from before one as evidence. A machine whose VNC has a `keymap` in its XML gets wrong characters, as it does from viewers. When a viewer leaves, QEMU lifts keys that a run holds. The last two are read from QEMU's code and not tried.

**8. Find text on any screen** (medium, after 7). The three OCR steps, and `screen.typeSecret` for login screens (see Decisions). Secret inputs are allowed only in the two UI tree assertions today, and every step with one reports "Private text assertion succeeded"; both change here.

**9. Workflows tab on the VM page** (medium, after 1; built). Runs of this machine, run a workflow here, try one step. The VM page is where people will look first, and power steps are enough to make the tab useful; screen steps appear in it with step 7. The run list and its details sit in `features/applications`, which the VM pages may not import, so they moved to shared UI. The history endpoints ask the provider's `find` for the owner, for every kind. A tried step can be stopped, because waiting for a state can take half an hour. On a machine without an owner, or of another account, an administrator is told why nothing runs there.

**10. AI on a VM** (large, after 8). As above. The AI agent tab on the VM page comes with it.

**11. Docker containers for administrators** (medium, after 5 and 2; built). `machine.start`, `machine.shutdown`, `machine.restart`, `machine.waitForState` and `container.exec`. Chosen by name, because a recreated container gets a new id. Device containers and Rebroid's own are refused, with every other container of its Compose project. Needs `feature.docker`. What differs from the first plan:
- A run is bound to the container's id only, not to its start time, because its own steps restart it.
- `machine.forceOff` and the state `healthy` were added.
- A command is a list of arguments without a shell. The editor makes the list from one line. The run saves the newest 16 KiB of each output, and the exit code decides whether the step succeeded.
- Commands are refused in containers with access to the host or to Rebroid's data. The power steps work on them.
- Being an administrator is checked before each step and after a command. API tokens cannot create, change or run these workflows.
- Webhooks and API tokens stay refused (decision 9).

**12. Snapshots as steps** (small, after 1; built). `machine.createSnapshot` and `machine.revertSnapshot`, through the existing service with its claims and hardware rules. As built:

- A step acts as the owner of the machine, so the hardware rules apply also when an administrator starts the run.
- Every revert reads the owner's open-machine limit. The service applies it when the snapshot brings a stopped machine back running.
- Both read the machine before they change it. A lost answer is "may have run" only after the change was sent; a run canceled before that sends nothing.
- A revert that ran succeeds also when the machine cannot be read after it.
- A name can come from a workflow input or an earlier step. There is no value for the date or the run, so a schedule with a fixed name fails from its second run on, as the name is taken.

Workspaces are not a step. When they exist, they register a provider that offers `screen`, `pointer`, `text` and the rest through the host stream process. The runner, editor and picker do not change.

**Order.** 1, 9, 2, 3 and 4 give a complete first release: workflows that switch virtual machines, by hand, on a schedule and from outside. 5 to 8 add the screen. 10, 11 and 12 stand alone after what they depend on.

## What people may still miss

- **One workflow over several machines.** "Start the server VM, then test the app on the phone" needs it. It is not in this plan, and there is no way around it inside Rebroid: a workflow cannot start another one.
- **Stopping an Android device from a workflow.** "Start if needed" exists, stopping does not. A stop waits for the device's running operations, and a workflow step is one of them, so the step would wait for itself. It has to run outside that gate and end the captured target. Possible later as `machine.shutdown` on Android.
- **Commands inside a VM.** See Decisions.
- **Steps that reach outside,** such as an HTTP request or a notification. No kind has them. They need no target and could be added at any time.

## What can be left out if this is too much

- Steps 10, 11 and 12. Nothing else depends on them.
- In step 4, the renames of `container.network.*` and the two UI tree assertions, if the container step is called `docker.exec`. Eight renames remain instead of sixteen.
- `reserve` on the provider. Only external devices need it, and `EXTERNAL_ATTACHMENT_RESERVATION` already is a small port. Webhooks reserve through the repository without the runner, so moving it costs more than it saves.

## Decisions for the owner

1. **Rename the neutral steps in format v3?** Yes. Otherwise a VM workflow says `android.tapNormalized` for good.
2. **Start a VM by a step or by a run option?** By a step.
3. **May people type on the console while a workflow uses it?** No, from the first screen step to the end of the run. They see why and can cancel. Mixed keys give wrong input.
4. **Screen size for VM steps?** Always 1280×800 at first. All leases of one machine must agree, and one size avoids the conflict.
5. **May a workflow type a saved password into a VM?** Yes, with its own step, by keys only, never through the clipboard, and never in results. A picture taken later can still show it if the guest shows it. Not on Android: there the text would pass through process arguments.
6. **Who may use containers as targets?** Administrators only, because containers have no owner.
7. **May an administrator run a workflow on a VM without an owner?** No, set an owner first. The scheduled power tasks can use such machines today, so this is stricter. Allowing it would need an exception to the rule that owner of workflow and target are the same.
8. **Commands inside a VM through the guest agent?** Not in this plan. It needs new protocol code, runs as root or SYSTEM, and works only where the guest has the agent.
9. **May webhooks and API tokens start workflows on containers?** No, decided on 2026-12-23. Whoever finds a webhook URL or a token is not an administrator, but would act as one for that workflow. If somebody needs it later: webhooks only, where an administrator picks one workflow and one container, only with power steps and waiting, checked again at each delivery. Tokens and commands stay refused, because a token is not bound to one workflow or container.

## Risks

- **Many VMs are not ready for screen steps.** The console needs a VNC socket, and setting it up takes a shutdown and a start. Step 1 does not need it.
- **A desktop has no UI tree.** Steps depend on OCR and positions, and will be less exact and slower than on Android.
- **A VM keeps running after a failed run** and counts against the limit. A failure path with `machine.shutdown` helps; a "when finished" block would be a later addition.
- **RDP may lock the console** that steps see on client Windows. It is untested. Decide it with the RDP work.
- **Editing a webhook's workflow** marks its listeners for review, as before. Saving without a change does not, even when the stored text is v2.

## Not checked

Speed and bandwidth of the console against a real remote desktop, typing on Windows guests, and OCR quality on desktops. `feature.workflows` depends on no other feature in the registry, so it stays on without Docker, but nobody ran it that way. The AI services and the web editor were read in part.

## Documents to change with the code

- ADR-0003 and `.dependency-cruiser.cjs`, in step 1: add `workflow-targets` to the platform modules the VM domain may import, to the rule that it imports only their contracts, and to the neutral ones that import no kind.
- `CONTRIBUTING.md`, "Automations": what a provider must keep, in step 1.
