# Platform redesign: agent, capabilities, contracts, routes

2026-12-21. Based on a review of every service (nine readers, each checked by a second reader told to refute it), a study of 13 comparable tools, and measurements on the dev stack. The agent decision itself is in [ADR-0010](../adr/0010-host-agent.md).

## What is realistic

**Half the code can't go without losing functionality.** There are 414,000 source lines, 199,000 test lines and 38,000 generated lines. `knip` finds no dead code and 0.2 to 0.8% of each app is copied. The readers claimed 42,000 removable lines; the check brought that to 25,000, part of it counted twice. Without double counting it is about **16,000 written lines (4%) and 21,700 generated lines**. Going further means dropping features. The largest candidates would be the AI and vision part of automations (6,400 lines plus tests) and the raw libvirt XML editors.

**50x is realistic for remote VM reads, bulk actions and multi-host pages, and nowhere else.** Reads from orchestrator memory already take about 1 ms. Android device lists come from SQLite. Workflow runs are dominated by the model, ADB and OCR, and video by the encoder.

| Path | Today | Calls sent together | With the agent |
| --- | --- | --- | --- |
| Tuning, health, host devices (60 ms host) | 580-1250 ms | 1-2 round trips | about 1 ms, pushed |
| Definition, pending, compatibility, console | 125-260 ms | 1-2 round trips | about 1 ms, pushed |
| Networks and pools pages, several hosts | slowest host | same | about 1 ms |
| Power action on 50 machines | 50 requests in a row | 1 request | 1 message per host |
| Opening a console | about 13 round trips | about 6 | 1-2 |
| Page HTML | 132 KB of messages (gzip) on every page | cached once | same |

The last two columns are predictions from round-trip counts, not measurements.

## Target shape

```text
browser ── edge ─┬─ web (pages, accounts, sessions)
                 └─ orchestrator ── kernel: access, flags, events, jobs, storage
                        │            capabilities: android, virtual-machines, docker,
                        │            automations, networking, registry, integrations
                        └─ mTLS, dialled by the agent
                              host agent: engine + libvirt │ firewall │ ADB + media
```

### Capabilities

A capability is a folder in the orchestrator and one in web that registers with a small kernel. Adding or removing one shouldn't mean editing shared files; today it means editing many of them: the flag registry, health, audit, settings, `main.ts`, the sidebar, search, permissions and more.

- **Orchestrator.** One definition per capability lists its flags and support probe, health checks, scheduled actions, audit checks, sealed columns, log sources and raw routes. Each platform module keeps its own small port, as ADR-0003 decided; the definition only gathers them. Restore steps are listed separately, because the offline restore runs without the app.
- **Web.** One definition lists routes, sidebar entries, search sources, guards, message namespaces and machine kinds.
- **Automations** becomes an engine. Command packs, target kinds and effects such as egress come from capabilities. Commands state what they need (screen, input, shell, files), so a VM can become a target without a rewrite.

This is worth doing for changeability. It removes almost no lines.

### Contracts

One shape is written up to five times: a type, a DTO class, OpenAPI, generated types and a web schema. The copies have drifted: web accepted host paths and bandwidths that the orchestrator refuses. The target is one zod schema per shape in a shared package, used to validate requests, generate OpenAPI and type the web client. The agent protocol keeps its own schemas: they check only the type and size of arguments, because the adapter says why it refuses, and limit results, because an agent is not trusted. The gain is that the copies cannot disagree. It was first called the largest reduction available, which the virtual machine requests do not bear out (step 5). Go one capability at a time, starting with virtual machines, and pin the error bodies before each step.

### Explicit variants

These encode a kind by which optional fields are set, and need a union:

- Workflow run target and grant: 14 optional fields, checked for `external` at each entry point.
- Host kind: nullable SSH columns and the id `local`. Becomes three explicit kinds with the agent.
- Firewall startup guards: applications whose id starts with `startup-`.
- AI provider: guessed from kind, protocol, flavour and a URL pattern.
- `EXTERNAL_ADB_ENABLED`: a process-wide flag that stands for a device kind.
- Android power context: 31 fields that are really one phase.
- Page read state: loading, failed and ready as separate booleans.

### Services

- **Merge into the agent image, as separate processes:** firewall agent, the control loop of the egress adapter, and later the display sidecar.
- **Keep:** the OCR sidecar (1.1 GB, optional), the Google Play worker (no privileges on purpose), and web beside the orchestrator with its own database. Web runs without root and can't read the orchestrator's state; one database would put password hashes in the process that holds the engine socket.

## Routes

Built. Rules: a path segment, its breadcrumb and its sidebar entry are the same thing. Every breadcrumb is a link the account may open; a group without its own page gets none. One thing has one URL. Sections of a detail page are path segments; query parameters are for filters and one-off actions.

`apps/web/src/shared/navigation/areas` registers every page once, with its name, its place in the sidebar and who sees it. The sidebar, breadcrumbs, headings, search and browser tabs read it, and the breadcrumbs follow from the path. Guards on the server still decide access.

| Area | Paths | Replaces |
| --- | --- | --- |
| Machines | `/machines`, `/machines/new/{android,vm}`, `/machines/vm/[host]/[uuid]/[section]`, `/machines/{android,external}/[id]/[section]` | `?view=` sections, `/virtual-machines/machines/[host]/[uuid]` |
| Registry | `/registry/apks`, `/registry/apks/[id]`, `/registry/templates` | `/registry?apk=` |
| Automations | `/automations/workflows`, `/automations/workflows/new`, `/automations/workflows/[id]/runs/[run]`, `/automations/{schedules,webhooks,runs}`, `/automations/runs/active` | `/automations`, `/automations/create`, `/automations/[id]/traces?run=`, `/automations/triggers` |
| Admin overview | `/admin` | `/platform` |
| Admin, Docker | `/admin/docker`, `/admin/docker/{containers,images,networks,volumes}/[id]/[section]` | `/runtime/*` |
| Admin, VMs | `/admin/virtual-machines/{hosts,machines,networks,storage-pools,templates}` | `/virtual-machines/*` |
| Admin, Android | `/admin/android/{defaults,display,viewer,external-devices}` | `/platform/{runtime,casting,console,external-adb}` |
| Admin, networking | `/admin/networking/{firewall,egress-gateways}` | `/security/{firewall,egress-gateways}` |
| Admin, system | `/admin/system/{health,features,maintenance-tasks,backups,logs}`, `/admin/system/health/orchestrator` | `/platform/{services,features,scheduler,backups,logging}` |
| Admin, integrations | `/admin/integrations/{ai-providers,ocr}` | `/platform/{ai,ocr}` |
| Admin, security | `/admin/security/{users,groups,account-policy,audit-log,security-audit}` | `/security/*` |
| Account | `/account/{preferences,security}`, `/setup/{password,mfa,usage}` | `/preferences/*`, `/account/*` |

Where this differs from the first plan:

- Hosts and VM templates stay under `/admin/virtual-machines`. `/registry/templates` shows the same templates to people who may create machines.
- `/registry/apks/review` does not exist: reviewers get more actions in the same list, not another view.
- `/machines/new/external` does not exist: connecting a phone is a dialog over the current page, opened from elsewhere with `/machines?connect=external`.
- `/registry` and `/automations` only send on to a page below them.

Old paths are not redirected. The page for active runs stays separate, because people without access to all runs can open it. Routes are typed, so the compiler finds broken links.

## Order

1. **Fixes and round trips** (done): everything the review confirmed that doesn't depend on the rest.
2. **Routes** (done): typed routes, then the move, with titles and breadcrumbs from one registry.
3. **Agent, first part:** connection, enrolment and versions; the existing `libvirt` module behind it; snapshot and changes; consoles. SSH stays as a second way, not recommended.
4. **Bulk actions and one event stream** (done): most bulk actions are one request instead of one per item, and a browser tab has one WebSocket for its live data. The stream replaced 15 timers, not the 20 first estimated. Of those, 12 still read once a minute in case a change was missed, and 3 are gone while the stream is live. Health checks have no change to announce and went from every 10 s to every 30 s. Computed from the intervals, not measured: an idle administrator's tab sends 5 to 6 background requests a minute instead of 26, plus what its page reads. Following a workflow run costs more than before, about one small read per event, because the stream says only that something changed. Without a stream the earlier intervals apply. Timers that measure something, follow one job or must run on a clock stay.
5. **Contracts,** one capability at a time, starting with virtual machines.
   - **Requests of virtual machines, libvirt hosts and their networks and storage** (done), with the network answers: one zod schema each in `@rebroid/core/virtual-machines`, which the orchestrator validates with and describes in OpenAPI, and web checks its actions with. The recipe of a new machine is still read by the orchestrator's own parser and has a second schema in web. Comparing the old and new validation found 36 kinds of difference between the copies. Measured over the eight commits, without generated files: 1,993 production lines added and 3,220 deleted, 1,227 fewer, and 2,353 more lines of tests. Code and tests together grew.
   - **Their other answers and the live machine events** (planned): this mostly deletes web's own parsers.
6. **Capability kernel,** first in web navigation and search, then in the orchestrator.
7. **Agent, second part:** Docker, firewall and ADB on other hosts. Docker URLs get their host then.

Steps 2 and 3 are independent. Every step leaves the app working.

## Rejected

- One database for web and orchestrator (see Services).
- A plain `tcp://` engine for remote Docker: the firewall, sidecar and local reads would still act on the wrong host.
- Moving the whole media path to Go: no measurable gain, and the scrcpy lifecycle needs manual testing for each change.
- One generic runner for helper containers and one generic form renderer: the check found they would save about 40 lines each.
