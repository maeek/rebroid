# Platform redesign: the plan

Last changed 2026-12-22. This is the current plan for the platform: where it is going, what is built, what comes next, what still has to be tried by hand, and what may come later. Decisions are in [docs/adr](../adr/). Streaming has a plan of its own, [streaming and capabilities](streaming-and-capabilities.md).

It is based on a review of every service, a study of 13 comparable tools and measurements on the dev stack.

## What is realistic

- **The code can't be halved without losing features.** On 2026-12-21 there were 414,000 source lines, 199,000 test lines and 38,000 generated lines. `knip` found no dead code, and 0.2 to 0.8 % of each app was copied. About 16,000 written lines (4 %) and 21,700 generated lines could go. More than that means dropping features.
- **Large gains in speed are possible for reads of a remote host, bulk actions and pages that show several hosts, and nowhere else.** Reads from the orchestrator's memory already take about 1 ms, and Android device lists come from SQLite. A workflow run is dominated by the model, ADB and OCR, and video by the encoder. The gain of the agent is computed from round trips and not measured yet ([ADR-0010](../adr/0010-host-agent.md)).

## Target shape

```text
browser ── edge ─┬─ web (pages, accounts, sessions)
                 └─ orchestrator ── kernel: access, flags, events, jobs, storage
                        │            capabilities: android, docker, virtual-machines,
                        │            container-workspaces (planned), automations,
                        │            networking, registry, integrations
                        └─ mTLS, dialled by the agent
                              host agent: libvirt │ planned: engine, firewall, ADB + media
```

### Capabilities

A capability is a folder in the orchestrator and one in web that registers with a small kernel. Adding or removing one should not mean editing shared files. Raw routes, live feeds, health, the security audit, scheduled tasks and the open-machine limit already work this way. The flag registry, permissions, navigation and search still name each capability.

- **Orchestrator.** One definition per capability lists its flags and support probe, health checks, scheduled actions, audit checks, sealed columns, log sources and raw routes. Each platform module keeps its own small port ([ADR-0003](../adr/0003-orchestrator-modules-for-virtual-machines.md)); the definition only gathers them. Restore steps are listed separately, because the offline restore runs without the app.
- **Web.** One definition lists routes, sidebar entries, search sources, guards, message namespaces and machine kinds.

This makes change easier. It removes almost no lines.

### Contracts

One shape used to be written up to five times: a type, a DTO class, OpenAPI, generated types and a web schema. The copies had drifted: web accepted host paths and bandwidths that the orchestrator refuses. The target is one zod schema per shape in a shared package. It validates requests, describes them in OpenAPI and types the web client. The gain is that the copies cannot disagree, not fewer lines.

The agent protocol keeps its own schemas. They check only the type and size of arguments, because the adapter says why it refuses, and they limit results, because an agent is not trusted.

Go one capability at a time, and pin the error bodies in tests before each step.

### Explicit variants

These encode a kind by which optional fields are set, and need a union:

- **Workflow run target and grant:** 14 optional fields (`AutomationRunTargetOptions`), and a check for `external` at more than 30 places. Part of step 6.
- **Firewall startup guards:** applications whose id starts with `startup-`.
- **AI provider:** guessed from kind, protocol, flavour and a URL pattern.
- **`EXTERNAL_ADB_ENABLED`:** a setting of the whole process that stands for a kind of device.
- **Android power actions in web:** a context of about 30 fields that are really one phase.
- **Page read state:** loading, failed and ready as separate booleans.

### Services

- **Merge into the agent image, as separate processes:** the firewall agent, the control loop of the egress adapter, and later the display sidecar.
- **Keep separate:** the OCR sidecar (1.1 GB, optional), the Google Play worker (it has no privileges on purpose), and web beside the orchestrator with its own database. Web runs without root and can't read the orchestrator's state. One database would put password hashes in the process that holds the engine socket.
- **The orchestrator stays one service.** The [streaming plan](streaming-and-capabilities.md#3-splitting-the-orchestrator-no) has the reasons and the numbers that would change this.

## Rules for routes

The routes are built. `apps/web/src/shared/navigation/areas` lists every page. These rules hold for new ones:

- A path segment, its breadcrumb and its sidebar entry are the same thing. Every breadcrumb is a link the account may open; a group without a page of its own gets none.
- One thing has one URL. Sections of a detail page are path segments. Query parameters are for filters and one-off actions, such as `/machines?connect=external`.
- Hosts and templates of virtual machines are under `/admin/virtual-machines`. `/registry/templates` shows the same templates to people who may create machines.
- The page for active workflow runs stays separate, because people without access to all runs can open it.
- Old paths are not redirected.

## Order

Every step leaves the app working.

1. **Fixes and round trips** (done).
2. **Routes** (done).
3. **Agent, first part** (built): connection, enrolment and versions, the libvirt adapter behind it, snapshot and changes, consoles and uploads. SSH stays as a second way, not recommended. **Open:** it has never run on a real host in a recorded test, see the checklist below. The reasons behind the design are in the [host agent document](host-agent-spec.md).
4. **Bulk actions and one event stream** (done). A browser tab has one WebSocket for its live data. It says only that something changed, so following a workflow run costs about one small read per event. Timers that measure something, follow one job or must run on a clock stayed.
5. **Contracts, first half** (done): the requests of virtual machines, libvirt hosts, networks and storage, and the network answers, in `@rebroid/core/virtual-machines`. Comparing old and new found 36 kinds of difference between the copies. Without generated files the code shrank by 1,227 lines and the tests grew by 2,353.
6. **Workflows for any kind of machine** (started). A workflow gets a target with a kind and capabilities, and a command says what it needs, such as a screen, input or files. Today workflows run on Android devices only; the console lease for virtual machines exists and has no user yet. The [plan](workflows-any-machine.md) has the steps and [ADR-0011](../adr/0011-workflow-targets.md) the decision.
7. **Contracts, second half** (done for virtual machines): the other answers of virtual machines and libvirt hosts, and the live machine events. Without generated files the code shrank by 1,339 lines and the tests grew by 608. The pages did not grow, and large lists parse as fast as before or faster. The recipe a person sends for a new machine still has two checks of its own: web's, and the orchestrator's, which says why it refuses one. **Open:** the other capabilities, one at a time.
8. **Capability kernel** (planned), first in web navigation and search, then in the orchestrator.
9. **Agent, second part** (planned): Docker, firewall and ADB on other hosts. Docker URLs get their host then.

The streaming plan has its own phases. The rest of its phase 0 and its prototypes don't depend on these steps. Its phase 2 and step 8 change the same code, so do them together.

## Still to verify by hand

None of this has a record of a full pass. It needs a person and real hardware. Use the [test stack](../../CONTRIBUTING.md#local-development), never a host with an active deployment. Write the date, distribution and versions beside an item when it is done.

**Consoles on a real KVM host.** A first pass on 2026-12-17 covered one Ubuntu 26.04 host with AppArmor (libvirt 12.0.0, QEMU 10.2.1) and a GNOME guest: the socket path, local access, resize with virtio-gpu, typing on `us`, `de` and `fr`, and the clipboard. It did not use a browser. Open:

- [ ] The console in a browser, through the edge, against a real QEMU.
- [ ] Ubuntu 22.04 or 24.04, and a host with SELinux: does the orchestrator reach the sockets, and which mount label or `security_opt` does it need?
- [ ] libvirt 8.0: the clipboard is reported as `host-too-old`.
- [ ] Windows with the virtio-win drivers: clipboard and resize. Resize with BIOS VGA and QXL.
- [ ] virt-manager still opens the console after Rebroid's setup, locally and over `qemu+ssh`.
- [ ] An SSH host: a user in QEMU's group, and root, reach the socket. The suggested `authorized_keys` line and `Match` block work with the distribution's own OpenSSH.
- [ ] Bandwidth and orchestrator CPU with one and with four viewers of a desktop, on a LAN.
- [ ] The automation lease through `VM_CONSOLE_AUTOMATION`: a screenshot, typed text and a paste.

**Hosts and machines on a real KVM host.**

- [ ] Local access without polkit, with monolithic libvirt (Ubuntu) and modular libvirt (Debian 13 or Fedora).
- [ ] The connection comes back after `systemctl restart libvirtd` or `virtqemud`.
- [ ] A real guest: start, shut down, force off, pause and resume, with the events arriving.
- [ ] A change made in `virsh` appears in the activity log as made outside Rebroid.
- [ ] A second host beside the first.
- [ ] The serial console stream of `@rebroid/libvirt-rpc` against a real guest. Nothing uses it yet.

**The agent on a real host.**

- [ ] The steps in the [host agent document](host-agent-spec.md#to-test-on-a-real-host), with an agent host and an SSH host.
- [ ] The measurements ADR-0010 leaves open: its table of reads again through an agent, the agent's memory use, and upload speed.
- [ ] `--read-only`, dropped capabilities, and SELinux.

**Browsers and phones.**

- [ ] Firefox: the VM console (typing with AltGr, clipboard, fullscreen, reconnect), and Android over WebRTC and over the WebSocket fallback, which now decodes with WebCodecs.
- [ ] The VM pages on a phone: lists, host and machine pages, dialogs as drawers, the console. Light, dark and OLED, also on a desktop.

**Android and the app.**

- [ ] scrcpy 5.1 on real ReDroid and a phone, by the [manual verification](../../apps/display-sidecar/README.md#manual-verification). It changed socket timeouts and startup. Include sound on Android 15 and 16.
- [ ] The Android 16 image with Google Play, on a fresh profile: Play Store updates, Maps, and a Google account that stays signed in.
- [ ] Egress gateways on native Linux, by the [table in the adapter's README](../../apps/egress-adapter/README.md#manual-verification).
- [ ] One full restore from the console, from backup to sign-in, in the built `app` image.

## Later

Ideas that fit and can be built. None is started or scheduled. S, M and L are small, medium and large.

**Security and operations**

- **Seal AI provider keys and keep the keyring out of web** (M). The keys are plain text in the settings file and in backups, and web inherits the orchestrator's environment. Specified in [secrets at rest](issues/secrets-at-rest/spec.md).
- **Fail CI on known vulnerabilities** (S). Only Dependabot looks for them today. Add a check of the dependencies and the images.
- **Safer releases** (S). Refuse to publish a release without its database fixtures, and compare all entities with the migrated schema; the check covers a few today. Add a backup archive of 1.0 as a fixture.
- **Close a race with egress gateways** (S). Turning the feature off while a device with a gateway is being created can slip through. The create needs the same guard as a route change (`runWithStableFlags`).
- **Guide for running Rebroid inside a KVM guest** (S). It keeps the privileged Android containers in one machine. Needs one try first.
- **Sign-in with LDAP or OpenID Connect** (L). For shared installations. The [spec](issues/external-auth/spec.md) has five open questions for the owner.
- **Scheduled backups with retention** (M). Backups are started by hand. An unattended one has no passphrase or needs a stored, sealed one. Restoring a single device could follow.

**Virtual machines**

- **Scheduled backups with a tested restore** (L). A backup can be started by hand, but there is no schedule, retention, copy to another place or restore into an isolated machine. Start with a full backup of one machine on one kind of storage.
- **Change devices while a machine runs** (M). Adding, changing or removing a device waits for the next start today. Start with CD media and the link state of a network card. Report the running and the stored state separately, and never retry.
- **Passthrough readiness** (M). Show IOMMU groups, drivers and devices given to two machines. Today a blocked device shows only when the start fails.
- **Advanced settings for those who look for them** (M). A history of definition changes, comparison of machines, huge pages and network filters.
- **Playwright tests of the VM pages** (M). No test covers the machine page, adding a host or a list with several kinds.

**Workflows, with or after step 6**

- **Type a secret input into a machine** (M). Secrets can only be compared with text on the screen today, but a workflow for a VM often starts at a sign-in screen. First check where the value could leak: process arguments, screenshots, the clipboard, OCR and what a model sees.
- **What the AI agent gets when no tool matches** (S). It is offered every optional tool it may use, which can include deleting files. The hints are Android words, so tasks on a VM would reach this more often.
- **Two webhook listeners on one machine** (M). The second one is skipped as busy. Running them in order needs a queue per target and a limit on waiting.
- **Virtual machines in the public API** (M). An integration can't list them or choose one for a workflow. A reference to a start or stop, so a client can follow it, is a separate step.
- **An MCP server** (M). It offers machines to outside AI agents through the same targets as workflows, with its own permission and tokens.

**Console**

- **Say what a maintenance task did** (S). A run shows only success or failure. An action could return a small result, such as the space the prune call reports. Don't use `docker system df`.
- **Say what turning a feature off stops** (S). The dialog counts devices, but not open consoles or active workflow runs. Each module reports its own count.
- **Send the messages once** (S). Every page carries all translations, 132 KB compressed on 2026-12-21.

## Rejected

- One database for web and orchestrator (see Services).
- A plain `tcp://` engine for remote Docker: the firewall, sidecar and local reads would still act on the wrong host.
- Moving the whole media path to Go: no measurable gain, and the scrcpy lifecycle needs manual testing for each change.
- One generic runner for helper containers and one generic form renderer: each would save about 40 lines.
