# Contributing

This guide covers the architecture, local development, checks and releases.
To run Rebroid, see the [deployment guide](docs/deployment.md).
Repository conventions for coding agents are in [AGENTS.md](AGENTS.md).

## Architecture

The `rebroid` service runs edge, web and the orchestrator in one container; the other boxes are their own services.

```text
browser ──HTTPS──▶ edge (nginx)
                    ├─▶ web ──────────────▶ orchestrator ──▶ container engine socket
                    │   console + BFF          │                ├─ ReDroid containers
                    ├─▶ display-sidecar ◀──────┤                ├─ gapps-patcher jobs
                    │   (virtual devices)      │                └─ egress-adapter (in VPN containers)
                    │                          ├─▶ firewall-agent (Unix socket, host network)
                    │                          ├─▶ stream-relay (Unix socket, host network)
                    │                          │     ├─ container workspaces (Selkies)
                    │                          │     └─ guests of the local host, remote desktops
                    ├─▶ external-adb ◀─────────┤
                    │   (USB/TCP devices)      └─▶ ocr-sidecar
                    └─▶ orchestrator (events, terminals, consoles, container screens, transfers)

another host: host-agent ──TLS with client certificates, in a WebSocket──▶ nginx ─▶ orchestrator
              └─ its libvirt and, if wanted, its Docker engine
```

| Path                   | Stack                      | Role                                                                                                                      |
| ---------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`             | Next.js, SQLite            | Console UI, accounts, sessions, permissions and the backend-for-frontend to other services.                               |
| `apps/orchestrator`    | NestJS, TypeORM, SQLite    | Devices and container workspaces through the container engine, virtual machines through libvirt, workflows, AI, settings. |
| `apps/display-sidecar` | NestJS, Go (Pion)          | ADB and scrcpy capture, WebSocket and WebRTC streaming, input. Also runs as the external ADB broker.                      |
| `apps/firewall-agent`  | Node.js                    | Applies per-device outbound rules with iptables or nftables on the host.                                                  |
| `apps/host-agent`      | Node.js                    | Runs on another host, connects to the orchestrator and makes the libvirt and Docker calls there.                          |
| `apps/stream-relay`    | Node.js                    | Opens the connections to container workspaces, guests and remote desktops from the host's network.                        |
| `apps/ocr-sidecar`     | Python, FastAPI, PaddleOCR | Text recognition for workflows and the AI agent.                                                                          |
| `apps/gapps-patcher`   | Shell, Python              | Unprivileged worker that assembles Google Play packages.                                                                  |
| `apps/egress-adapter`  | Shell                      | Forwards an egress gateway's traffic out of its VPN container's tunnel, never out of Docker networks.                     |
| `deploy/edge`          | nginx                      | TLS termination and routing.                                                                                              |
| `deploy/stream-client` | JavaScript, shell          | The page of a container screen and the script that takes the pinned Selkies client into the app image.                    |
| `deploy/app`           | Dockerfile, Node.js        | The app image and its supervisor: orchestrator, web and edge in one container, the firewall agent or the stream relay.    |
| `packages/*`           | TypeScript                 | Shared code in `@rebroid/core`, the libvirt and engine adapters, protocol libraries and generated API contracts.          |

### Images and services

Five images are published: `app`, `display-sidecar`, `ocr-sidecar`, `egress-adapter` and `host-agent`.

- **`app`** runs the `rebroid` service.
  [`supervisor.mjs`](deploy/app/supervisor.mjs) starts the orchestrator as root, then web, then nginx, each once the previous one is healthy.
  Web and nginx's workers run as the unprivileged `rebroid` user.
  When one of the three exits, the container stops.
  Before starting them the supervisor applies a restore scheduled from the console (`rebroid-app restore --pending`), and `SIGUSR2` restarts all three in place; `pnpm test:supervisor` covers both.
  The same image runs `firewall-agent` and `stream-relay`, each with its name as the command.
- **`display-sidecar`** also runs `external-adb`.
- **`egress-adapter`** is pulled by the orchestrator, with its own release as the tag (`latest` for other builds).
  It refuses an image whose `com.rebroid.egress-adapter.version` label is not the one it expects.
  `EGRESS_ADAPTER_IMAGE` names another image.
- **`host-agent`** runs on other hosts, and with `host-firewall` as the command the firewall beside the agent.
- **`gapps-patcher`** is not published: the orchestrator builds this worker from source on first use.

`compose.yaml` lists `egress-adapter` and `host-agent` behind a profile of the same name, so that Bake and the offline export find them and `up` never starts them.
The Selkies client comes from the release named in `deploy/app/Dockerfile`, never from a workspace.

The three processes of `rebroid` talk over loopback.
Other containers reach web only through nginx's internal listener on port 3102, which forwards viewer authorization.
Web keeps its data in `/app/web-data`; only root can read the orchestrator's state.

**Ports.** nginx listens on 3443 for the console, for the screens of container workspaces, below `/w/`, and for host agents, at `/host-agents/connect`.
Everything below `/w/` is sent sandboxed (`stream-headers.conf`), so the browser gives it an origin apart from the console's.

**Requests.** Browsers talk only to the edge.
It serves `/_next/static/` from the image, compressed when the image is built.
Other ordinary requests go through `web`.
These go straight to the owning service after `web` authorized them: viewer media, the live event stream, terminals, virtual machine consoles (`/console/vm/sessions/`), remote desktops (`/console/remote/sessions/`), container screens (`/w/`), backup transfers (`/backups/transfer/`) and volume uploads (`/virtual-machines/transfer/`).
`web` refuses a change that comes from another origin (`server/http/csrf.ts`), and every way to sign in ends in `openSession` of `server/auth/sign-in.ts` ([ADR-0014](docs/adr/0014-account-sessions.md)).
For the sessions that stay open, `checkOpenSession` in `apps/web/src/server/auth/open-session.ts` decides whether an account may go on.
Web answers 403 only when it may not; anything that could not be read is another status, and the owning service then keeps an open session for up to a minute and opens no new one.
Services authenticate to each other with shared secrets that the orchestrator generates.

**When to add a service.** Keep one separate only when it needs other privileges or networks: the firewall agent and the stream relay need the host network (the relay none of the agent's privileges), devices can reach `display-sidecar`, and `external-adb` reaches the LAN and USB.

**Optional services.** `firewall-agent`, `stream-relay`, `external-adb`, `ocr-sidecar` and `display-sidecar` can be removed.
The first four are connected by one environment variable each on `rebroid`, without a default, so a deployment without the service reports its feature as unsupported.
The orchestrator knows the display sidecar by a built-in address; `DISPLAY_SIDECAR_EDGE_HOST` names it for nginx only, which looks the name up for each request and so starts without it.
Nothing else may need an optional service at start-up.
`pnpm test:compose` checks that the stack still resolves without them.

**Settings.** `rebroid` reads the optional `deploy/.env` as a whole, so a setting of the orchestrator or web needs no Compose line.
Every other service gets only the variables listed under its `environment`: add a new one there, and to [Configuration](docs/configuration.md).
The test stack reads the same file.

### Shared code

`packages/core` (`@rebroid/core`) holds framework-neutral code shared by the apps, in the groups `access`, `android`, `automation`, `capabilities`, `contracts`, `firewall`, `host-metrics`, `logging`, `machines`, `relay`, `text` and `virtual-machines`.
Import it through public subpaths such as `@rebroid/core/automation/definition`.
The `exports` map blocks internal modules, and a group has no entry of its own (`@rebroid/core/capabilities/index`, not `@rebroid/core/capabilities`).

Type checks, the web app and the tests read its TypeScript source through the `@rebroid/source` export condition, so they need no package build.
The Node services and the images run its compiled `dist`, which `pnpm build` produces first.

A **standalone protocol library**, such as a client for an external service's wire protocol, gets its own package:

- It contains no Rebroid concepts: no NestJS, logging, configuration, failure codes or feature flags.
  It depends on as little as possible and owns its tests.
- Its licence follows its upstream when it is derived from upstream files: a package generated from LGPL protocol definitions is LGPL-2.1-or-later.
- Usually one place consumes it, adapts it to Rebroid and translates its errors.

An **adapter that runs in two apps** is a package as well: `@rebroid/libvirt-adapter`, `@rebroid/engine-adapter` for a container engine, and `@rebroid/agent-protocol`, the connection between the orchestrator and a host agent.
None of them knows NestJS or the database, because the host agent runs them too.

`pnpm packages:check` lists the allowed consumers of each package (`scripts/check-package-boundaries.mjs`), and `pnpm boundaries` the folders that may import them.

Keep a standalone package publishable, even while it stays `private`:

- `build` writes only the library to `dist/`.
  A `files` list and `publishConfig.exports`, which drops the `@rebroid/source` condition, decide what a tarball holds.
- A dependency that only one transport or feature needs goes on its own export subpath, as an optional peer dependency that the consuming app installs: `@rebroid/libvirt-rpc/ssh` and `ssh2`, for example.
  `@rebroid/libvirt-adapter/ssh` follows the same rule, so the agent never loads `ssh2`.
- `pnpm libvirt-rpc:check` fails if the generated code of `@rebroid/libvirt-rpc` is out of date, or if its tarball ships tests, sources or tooling or keeps workspace-only versions.
  The first run downloads libvirt's sources.
  The package supports Node.js 20 and newer, and CI runs its tests on 20, 22 and 24.

### Egress gateways

An egress gateway routes a device's internet traffic through a VPN container the operator runs; the [operator guide](docs/egress-gateways.md) describes it from the outside.
The device keeps its own per-app network, so ADB, the display sidecar and the firewall still reach it at its own IP.
Gateway assignment is a firewall policy change and follows the firewall invariants in [AGENTS.md](AGENTS.md#runtime-invariants).

- **Orchestrator `egress-gateways` module** owns gateway records and exports `EGRESS_GATEWAYS`.
  Its supervisor finds each VPN container by name through Docker events, creates the gateway's egress network (bridge `rbeg<slot>`, IPv6 off), attaches the container at a fixed IP, runs the adapter in the container's network namespace and polls its health to derive the gateway state.
  A replaced container is reported to web's internal events route for the audit log.
  Availability needs both feature flags, the `HOST_BRIDGE_NETWORKING` capability and the firewall agent's `egressRouting` health.
- **Docker module** exposes `DOCKER_EGRESS_NETWORKS` and `DOCKER_EGRESS_ADAPTER`.
  Per-app networks are created with a pinned subnet whose dynamic range is the upper half, so the device's fixed IP, the first host, is never taken by other attachments.
- **Network policy** adds the `egress` section of `@rebroid/core/firewall/policy` (gateway IP, egress and source bridges, route table) to a routed device's policy, also for Unrestricted devices, and fails closed when the gateway can't be resolved.
  A routed device with a fixed IP gets its full policy before its container starts.
  `AndroidAppsEgressRouteService` changes a route inside the per-app policy gate.
- **Firewall agent** installs, per routed policy, two ip rules (priorities 15200 and 15201) and a route table in 52000 to 52999 with a default via the gateway and an unreachable fallback, plus an `RB_EG_` chain that drops traffic not leaving through the egress bridge (local destinations excepted) and DNS to anything but the gateway, an INPUT drop for DNS to the host and an IPv6 drop.
  Rules and routes are tagged with routing protocol 210, and the agent only removes or compares tagged entries, so other tools' entries in those ranges are left alone.
  A reconcile removes stale routing, commits the iptables rules, then adds routes, so every partial state fails closed; a 30-second check restores routing that something else removed.
  Hosts that never had routed policies (tracked in the agent's state file) skip the routing and ip6tables reads, and a host without IPv6 has nothing to drop.
  A missing egress bridge leaves only the unreachable route.
  The nftables adapter reports routing unsupported on Docker's nftables backend, whose network isolation it can't override.
- **[`apps/egress-adapter`](apps/egress-adapter/README.md)** forwards from the egress network into the tunnel and never into Docker networks, masquerades, clamps the TCP MSS and keeps its rules in place against the VPN's own firewall.
- **Automations** switch a route for one run with `android.network.setEgressGateway`.
  A restore record in `automation_run_egress_restores` is written before the switch and applied on finish, cancel and restart recovery; a backup restore applies unapplied records in the staged database.
- **Web** has the gateway admin page under Networking, the Internet route section of the device Network tab and the create form, with DTOs in `apps/web/src/shared/contracts/egress-gateways.ts`.

Changes to the adapter's rules, the agent's routing rules, their install and removal order, or the health check need the adapter's [manual verification](apps/egress-adapter/README.md#manual-verification) on a native Linux host.

### Live updates

A browser tab holds one WebSocket to the orchestrator (`browser-events`, `/api/v1/events/ws`), opened by `LiveEventsProvider` around the whole console.
It carries two things:

- **Feeds** send the data itself, such as the states of virtual machines.
  A domain adds its feed to `BROWSER_FEEDS`, and the feed opens and closes with its feature.
- **Topics** say only that something is to be read again.
  A module publishes a topic to `CHANGE_BUS` after the change is committed, for everyone or for an owner, and never puts data in it.
  The browser then reads through `web`, which checks access.
  Administrators hear every topic; only they hear of something that has no owner.

In web, `useLiveQueryOptions` makes a query follow topics and `useTopicChange` calls a function.
A query is read at once, then at most every 2 s, and once a minute in case a change was missed.
Without a live stream it polls at its own interval.
`useRunEventSubscription` follows one workflow run and reads its stored events in order.

What to keep in mind when you change it:

- The orchestrator keeps no replay, so every `ready` frame counts as a change of every topic.
- An idle system stays silent: don't publish `devices` for viewer activity or for a check that found nothing new.
- A feed event wins over a list read or an action's answer that was asked for before it (`virtual-machine-cache.ts`).
- `POST /events/token` makes a single-use token for the scope and feeds `web` grants the account.
  The browser renews it on the open socket every 45 s; a token for another grant closes the stream, and the browser starts over.
- `web` calls `POST /events/revoke` when an account's access changes or one of its sessions ends.
  It works whatever features are on.
- An account has at most 50 streams and 100 unused tokens.
  A browser that is too slow to read is closed and tries again later.

### Actions of a page

A handler that sends one request runs it through `useAction` (`apps/web/src/hooks/use-action.ts`).
It keeps the pending state, ignores a second click, shows the failure as a toast or keeps it for the dialog, and passes a redirect to the sign-in on to Next.
The operation throws when it fails, so give it the result of a Server Action through `unwrapActionResult`.
Rows whose actions may overlap need more than one hook.
Write the state by hand only where the hook does not fit, such as for uploads with progress, optimistic changes that are rolled back, and a button that stays pending while the page changes.

### Behaviour that pages share

A page says what is its own, and these decide the rest.
Extend them before you write the same thing in a page.

- **A settings form with a save bar**: `useSavedDraft` (`apps/web/src/shared/ui/settings/use-saved-draft.ts`) keeps what is saved and what the person edits, counts the changes, saves and confirms.
  When the saved values change elsewhere, the edited fields stay.
  Editors that also create something, or save through several requests, keep their own state.
- **A page that could not be read**: give `PageLoadFailure` or `PlatformRouteUnavailable` the `failure` of the read and a title.
  They choose the text, also for a silent container engine and a feature that was turned off.
- **Selected rows**: `useRowSelection` takes the rows on screen and answers the selected ones, so a bulk action never reaches a row that a search hides.
  Rows without an `id` bring the function that the grid gets as `getRowId`, such as `hostResourceKey` for what libvirt has on several hosts.
- **Rows of an earlier visit**: put `ActionsWait` around everything that shows them.
  Data grids, machine tiles and machine menus inside wait by themselves; a button of your own asks `useActionsWait`.
- **What a tab remembers**: `useStreamedPage` and `useStreamedQuery` keep and drop it.
  `forgetEverythingShown` clears all of it after a refusal or a change of features.
- **A Server Action called in the browser** answers with a result and never throws ([Server Actions](#server-actions)): a production build drops the text of a thrown error.

### Form dialogs

A dialog with one form is a `FormDialog` with a `DialogForm` in it (`apps/web/src/components/ui/form-dialog.tsx`).
They hold the title, the failure, Cancel and the submit button, disable the fields and stay open while the request runs, and become a drawer on phones.
Keep the fields' state and `useAction` in a component inside the frame: it is mounted only while the dialog shows, so nothing has to be reset.
A question without fields is a `ConfirmMutationDialog`.
Build on `ResponsiveDialog` for dialogs with several steps, a fixed footer or their own scroll areas.

### Server Actions

Write a Server Action with `serverAction` (`apps/web/src/server/actions/server-action.ts`): `access` authorizes the account, `input` is the schema of what the browser sends, `run` does the work and `failure` is the text for an error without one.
It checks access before the input, so a refused account learns nothing about its input.
An action takes one value: an id, or an object such as `{ id, input }`.
A change to one Docker host uses `dockerHostAction` (`server/orchestrator/platform/platform-audit.ts`), which also asks for an administrator and records the change in the audit log.
Use `runSafeAction` only for an action without input, or where the permission depends on the input.
A client below `server/orchestrator` holds reads and the requests that several places send.
In the virtual machine actions, a request that only one action sends is written in that action.

### Bulk actions

A bulk action in `web` is one Server Action that takes the list of items and calls the action for a single item through `runBulk`, so permission, feature check, validation and audit record stay per item.
Don't call a single action in a loop: Next runs the Server Actions of a page one after another and renders the page again after each one that revalidates.

`runBulk` works on 6 items at once; pass `concurrency: 1` where the order matters or the backend takes one change at a time.
After 20 s it starts no new item and returns the results it has.
In the browser, `runBulkAction` sends the rest and shows one message for all of them.
Give it `deselect` and `refresh`: it takes what worked out of the selection, and reads the page again only when the Server Action has not done so.
Actions that can take minutes for each item, such as running maintenance tasks, stay one request per item.

### Grids

- **Sorting.** A grid that holds all its rows leaves out `onSortingChange` and gives each column an `accessorFn`; `DataGrid` sorts by it, text in natural order.
  `sorting` is then only the first order.
  A grid that the server sorts, or whose order the address keeps, passes `onSortingChange`.
- **Filters and text in the address.** The main list of a page keeps its filters and its text there, so a reload, Back and a shared link keep them.
  When all its rows are in the browser, `useAddressFilters` holds the filters and `useAddressGridSearch` the text, as `q`; pages need not read them on the server.
  The lists of Docker resources are read whole too, because Docker has no pages for them: `platform-grid-utils` filters and sorts them, for the page and for the workspace search alike.
  A list in a dialog, a second list of a page and a text that may hold a secret, as in logs, stay out of it.
  A filter chosen while the details of a row are open stays when they close, also with Back.
  Never pass `window.history.state` on to `replaceState`: Next.js ignores an address that comes with its own marks, and writes the old one back later.
- **Columns and filters.** Say each thing once.
  A text `header` also names the column in cards, row details and menus; `meta.label` is only for another name, or null for none.
  `dataGridFilters` makes the selects and the chips of the applied filters from one description of each filter.
  A list that covers several hosts takes its column and filter from `hostColumns` and `hostFilterOf`.
- **Text search.** `useAddressGridSearch`, and `useLocalGridSearch` for a list outside the address, hold the typed and the applied text and find rows that the text hides.
  Spread their `search` into the workspace's `search`.
- **Actions on selected rows.** Describe each once, in `selection.bulkActions` of `DataGridWorkspace`.
  The selection bar shows them, and so does the menu of a row that is one of several selected.
  `selection.actions` is for controls that are no plain actions.
- **Docker resources.** The lists of containers, images, networks and volumes are one `RuntimeInventoryGrid`.
  A kind brings its columns, filters, actions and notices.

### Machine menus and selection

What an account can do with a machine is defined once per kind, in `apps/web/src/shared/machine-actions/<kind>`.
The menus that show it are in `shared/ui/machine-actions` and know no kind, because nothing in `shared/ui` calls the server.
Its hook, such as `useContainerActions`, answers the groups of the menu for one machine and the account's abilities, the action that leads the header of its page, and the dialogs.
The page, the tile, the row, the sidebar and the overview all render those groups.
Render `dialogs` once for a whole list and outside of the menu, because a menu unmounts when it closes.
`useRecentMachineActions` brings the kinds together for the lists of recent machines.

The groups are always open, power, edit and danger; `machineActionGroups` puts them in this order.
A new action goes into the hook, never into one of the menus.

On Machines, a kind that can be selected answers `selection` in its `InventoryKind`: for each bulk action, the chosen machines it can work for and how to run it.
The floating bar puts the kinds together.
Machines that an action worked for leave the selection, and the others stay for another try.
Virtual machines have no bulk delete, because each asks which of its disks go with it.

### Resource history

Every host measures itself and keeps its own history.
The code for it is in `@rebroid/core`: `HostRecorder` in `host-metrics`, and `ContainerRecorder`, `MachineRecorder` and the storage in `metric-history`.
The orchestrator runs them for its own host, and the host agent for its host.
Nobody measures the virtual machines of a host over SSH.

- **Reading.** `readHost` reads `/proc`, `/sys` and the sizes of the mounted disks.
  It returns counters: the recorder works out shares and rates from two readings, and leaves them out after a restart of the host or a gap.
- **What a container sees.** The kernel files are the host's, except for the network.
  A reading has network counters only where physical interfaces are visible, as for an agent with the host's network.
- **Virtual machines.** `listMachineStats` of the libvirt inventory reads every running machine in one call, 20 s after the host and 10 s after the containers, and the next measurement waits for the end of the one before.
  A machine that hangs during the call costs one sample of all of them: the next call passes over it.
- **Settings.** `MetricSettingsService` keeps what an administrator chose: whether to store anything, how often to measure and for how many days.
  Until then every host uses its own `METRICS_RETENTION_DAYS`.
  An agent is told when it connects and when the choice changes, with the whole choice, and saves it in `metric-settings.json`, so that a restart deletes nothing that should be kept.
- **Storage.** A sample for each measurement, kept as it is until it is too old and averaged only when a graph is read, into 300 points at most.
  A time without a sample has no point.
  The orchestrator has the tables in its main database, made by a migration.
  The agent has `metrics.sqlite` in its state directory, and `openMetricFile` adds columns that an older file lacks.
  A new column needs both.
  The samples of virtual machines are whole numbers in the units of `machineMetricUnits`, under a number that stands for the UUID, which takes about a quarter of the space.
- **Other hosts.** `host-metrics` asks an agent through the operations of its `host` service, listed in `@rebroid/core/host-metrics/agent-operations`.
  `docker-maintenance/metrics` and `virtual-machines/metrics` reach them through `AGENT_METRICS`.
  The orchestrator stores nothing of the answers.
  The containers list shows the last answer and renews it behind the page.
- **In the console,** `shared/ui/platform/usage-history` draws the graphs.
  One chart holds two lines at most, the second dashed, in the colors of what they measure ([DESIGN.md](apps/web/DESIGN.md#named-rules)).

### Alerts

`alerts` keeps the rules, the open and ended alerts and the destinations.
It watches nothing itself: a module adds an `AlertSource` to `ALERT_SOURCES`, and is asked once a minute with the rules that are on.
`host-metrics` watches the hosts and `docker-maintenance/alerts` the containers.

- **A look** answers what is wrong and has been for as long as its rule says, from stored measurements or its own record.
  `endOf` decides about an open alert that was not found again: it recovered, its subject is gone, or it can't be told now, such as while the host is away.
  A source that fails keeps its alerts open.
- **Open alerts** are in the database, one for each kind, host and target, so a restart neither repeats nor forgets one.
  A rule that is turned off ends its alerts without a message.
- **Sending** is a queue in the same database, written in the transaction that opens or ends the alert.
  What is due for a destination at once goes as one message.
- **Destinations** are sealed, as their address is often a secret of its own.
  Only the host name of the server is answered, and no failure or log names more.
  Only administrators may set one, so any address is allowed, also in the LAN.
- **A new kind** needs an entry in `contracts/alert-values`, a source, the message in `delivery/alert-text`, and in web the texts in `alerts.json` and `shared/model/alerts/alert-text`.

### Background jobs

`job-log` keeps what goes on without a page, for the bell of the administrators: the runs of maintenance tasks, clean-ups, image pulls and builds, container updates and backups.
A module that does such work injects `JOB_LOG` from `job-log/contracts` and wraps it in `run`, or calls `start` when the end comes from somewhere else.
The log never throws and never holds up the work.

- **Words.** The lines and errors of a job are Rebroid's own.
  What an engine or a registry said goes in only as its public message.
- **Storage.** A running job is in memory and is written down when it starts and when it ends.
  A job that was running when Rebroid stopped ends as failed at the next start.
  `jobLimits` in core has how many jobs and lines are kept, and for how long.
- **Who started it** comes from web in the header `x-rebroid-started-by`, read with `@JobStarter()`.
  It is for display only and grants nothing.
- **A new kind** needs an entry in `jobKinds`, and in web its name in `shell.json` and its icon and page in `features/shell/notification-center/job-text`.
  The run of a maintenance action has the type of the action as its kind.
  An action that logs its own jobs says so with `keepsOwnJobs`.

### Virtual machines

Virtual machines run on libvirt hosts, beside devices and not behind a shared backend interface.
A host is `local` (the socket of the machine Rebroid runs on), `agent` (recommended) or `ssh` (not recommended).

| Part                       | Owns                                                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/libvirt-adapter` | Everything that touches `@rebroid/libvirt-rpc`, libvirt XML and error numbers. Its `/contracts` speak of hosts, machines, networks and storage, never of domains, and load no adapter code.                           |
| `libvirt`                  | The host records and one adapter host per record. It routes every call to the host it names.                                                                                                                          |
| `host-agents`              | The agents' certificate authority, identities, WebSocket and connections. `libvirt`, `docker`, `host-metrics` and `remote-desktops` follow the agents through `HOST_AGENTS.consumer(name)`.                                              |
| `zones`                    | Which accounts may run machines on which hosts. Each kind asks `ZONES` before it creates or starts a machine.                                                                                                         |
| `virtual-machines`         | The domain. It depends only on contracts.                                                                                                                                                                             |
| `apps/host-agent`          | The process on another host: configuration, its identity file, and the adapters behind `@rebroid/agent-protocol`.                                                                                                     |
| `packages/rfb`             | The RFB (VNC) protocol. The console's own security handshake is in the adapter, the pipe to the browser in `console-sessions/vnc`. [Continuous updates](packages/rfb/README.md#continuous-updates) for QEMU are here. |

`libvirt`, `host-agents` and `virtual-machines` are modules of the orchestrator.
Below, paths such as `console/` and `inventory/` are in `packages/libvirt-adapter/src`; those that start with `libvirt/` or `virtual-machines/` are in the orchestrator.

`pnpm boundaries` enforces the direction `virtual-machines` → `libvirt` → `host-agents`.
None of the three imports device code, and device code never imports them.
Other modules use only the `contracts` and module file of `libvirt` and `host-agents`, and no module reads another's tables.
Only `libvirt` loads `@rebroid/libvirt-adapter/ssh`.
`/testing` is for specs.

Platform modules such as health and scheduled tasks don't import a kind of machine either.
Each domain registers with the ports they own, which [Adding a capability](#adding-a-capability) lists.
The one shared concept is the owner's open-machine limit: `open-machine-ledger` sums the counters that `android-apps`, `virtual-machines` and `container-workspaces` register, inside the transaction that admits a machine.

`feature.virtual-machines` is off by default and always supported, because hosts are added in the console.
For the local host set `LIBVIRT_LOCAL_HOST_ENABLED=true` and mount the host's libvirt socket directory at `LIBVIRT_SOCKET_DIR` (default `/var/run/libvirt`).

#### Hosts and connections

The `libvirt_hosts` table holds the host records.
The local host has the fixed id `local` and keeps its record when the configuration turns it off.
`LibvirtHostsService` keeps one adapter host per record: `createLocalLibvirt`, `createSshLibvirt` or `createRemoteLibvirt` for an agent.
All three have the same ports, state and events, and the same contract suites run on each.
Turning virtual machines off stops every host, and calls then fail with `HostUnavailable`.
Turning agents off (`feature.agents`) stops every host but the local one.
Those hosts stay in `LibvirtHostsPort.list()`, because owners, notes and claims of a host that is not in it are deleted; what the console shows comes from `listShown()`.
`HostAgentsPort.hosts()` is empty then, so Docker and the metrics stop following agents as well.
The host records serve Docker too, and the first agent can be what brings Docker, so their routes are there while virtual machines, Docker or agents are on (`RequiresAnyFeature`); only SSH and what libvirt answers need virtual machines.
Adding a host and the pages of the hosts need agents.
While those are off, web shows the state of a host's agent and engine instead (`host-docker-state.ts`).

libvirtd runs 5 calls per client, then stops reading that connection, and cannot cancel a call.
So the calls of a host are spread over lanes (`connection/host-lanes.ts`, which says what each libvirt call may wait for).
A call that can wait for QEMU, a guest or storage never shares a connection with one that cannot:

| Lane     | Connections × calls | For                                                                        |
| -------- | ------------------- | -------------------------------------------------------------------------- |
| `events` | 1 × 32              | Event subscriptions, keepalive, the machines and networks of a snapshot    |
| `read`   | 2 × 32              | Calls libvirtd answers from its own state                                  |
| `slow`   | 1 × 3               | Reads that wait for QEMU, a guest agent or storage                         |
| `pools`  | 1 × 1               | Listing the storage pools                                                  |
| `change` | 2 × 3               | Every change that is not named below                                       |
| `long`   | 1 × 3               | Snapshots, ending block jobs, copying disks, creating and deleting volumes |
| `power`  | 1 × 2               | Turning a machine off by force                                             |
| uploads  | 2 × 1               | Volume uploads, each on its own connection                                 |

- Except on `events` and `read`, one machine, network or pool has at most one call per lane, so a machine that hangs does not hold up the others.
  A slot is free when the daemon has answered, not when the caller gave up.
- Every call goes through `runHostCall`, with a deadline that includes the time in the queue.
  A call that got no slot in time fails with `Timeout` and the reason `host_busy`, which means that it was not run.
- Errors are mapped to the closed `LibvirtAdapterError` kinds.
  The raw detail goes to the log only.
- A host below libvirt 8.0 or QEMU 6.2 is `unsupported`.
  Failed hosts retry after 1 s to 30 s.

Code in the adapter plugs in through three seams: a `HostTransport` opens one client, `HostConnectionHooks` tell when a host connects and disconnects, and services get `HostCalls` to run a call on a lane or open a connection for a stream.

#### Hosts with an agent

The agent opens a WebSocket to the console's address and speaks TLS inside it, so any proxy on the way may end the outer TLS.
In the inner one both ends show a certificate of the orchestrator's own authority.
The agent's certificate names the host, and the host's record names the one key it accepts.
Over that connection the orchestrator is the HTTP/2 client.
One connection carries calls and feeds, one live streams (consoles, Remote Desktop, container logs) and one uploads.
The agent names what it serves: `libvirt`, `engine`, and `workspaces` beside an engine.
[ADR-0010](docs/adr/0010-host-agent.md) has the reasons, and `packages/agent-protocol/src/limits.ts` every limit.

- **A new port method** needs a row in `operations/libvirt-operations.ts` (its kind, the schemas of its arguments and result, and its deadline) and its implementation in the adapter.
  The agent, the protocol and the routing follow by themselves.
  An agent that does not know an operation answers so, and the call fails with `Unsupported`.
  Docker has [a table of its own](#docker-hosts).
- **Never trust an agent about anything but its own host.** The agent checks arguments and the orchestrator checks results, by size before parsing and by shape after.
  Join data of several hosts by host id, not by UUID alone.
- **Nothing is retried.** A change whose answer was lost ends with `ConnectionLost`; `mayHaveRun` says whether a failed change may have happened.
- **Calls wait in the orchestrator, not in HTTP/2.** An agent runs 64 streams of a connection at once.
  Its Node still counts a stream for a moment after it was reset and refuses the one that follows, so `stream-slots.ts` reuses that place only after the agent has answered a ping.
- **Agents of other versions.** An agent says in `agent.describe` which operations it knows and in which revision.
  `compatibilityOf` in `host-agents/compatibility` compares that with `agent-support.json`, and `HostDto` has the answer.
  It informs and never refuses.
  An agent from before `agent.describe` (v1.0.0) is judged by its version.
- **`agent-support.json`** names the oldest supported agent and the release that brought each operation.
  List a new operation under `next`, or a test fails, and say under **Agents** in `CHANGELOG.md` what needs a newer agent.
  A new optional argument raises the `revision` of its operation, because an older agent refuses the whole call; list it again as `name@2`, and leave the argument out for an agent without it.
  A new field of a result must be optional.
- **Change `PROTOCOL_VERSION`** only to change or remove an operation or to add a value to an enum of a result.
  It refuses every older agent, so keep the older form as long as `oldest` in `agent-support.json` needs it.
- **The authority** is made with the first enrolment token, sealed with the orchestrator's keyring, and dropped with the last agent host.
- **On shutdown** the link closes before the hosts stop.
  Otherwise the agents would be refused, and wait 30 s instead of trying again within seconds.
- **A host that is not used** has its agent refused with `not-accepted`, because it or a feature is off.
  The agent doubles its wait from 30 s to 2 minutes and warns only the first time.
  `link.ts` allows for that wait before it reports such an agent as away.

#### Hosts over SSH

Not recommended; for hosts where no agent can run ([ADR-0006](docs/adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md)).
The record adds the address, port, user, pinned host key, public key and the private key sealed with the keyring.

- The first connection pins the host key it is shown, unless the administrator supplied a fingerprint.
  A later mismatch is `host-key-changed` until an administrator accepts the new key.
  A new key pair replaces the current one only after the first successful connection with it.
- A host has at most 12 SSH connections with one session channel each, and at most 3 of them log in at once, so the default `MaxSessions` and `MaxStartups` of sshd are kept.
- An SSH host can get an agent: it stays on SSH until the agent's first connection, which makes it an `agent` host and clears its SSH columns in one transaction.
- A missing keyring is never created again while sealed host keys or the agent authority exist (`workflow-keyring.ts`).

#### Console

A machine's console is QEMU's VNC server on a Unix socket ([ADR-0007](docs/adr/0007-vm-rdp-with-vnc-console.md)).
`LibvirtConsoleService` (`console/`) reports its state and opens the stream.

- **The VNC password never leaves the adapter,** and with an agent never leaves that host.
  The adapter reads it from the secure XML, does the RFB version and security handshake itself and hands out a stream that is past it.
  Callers start with ClientInit.
- **The socket path** comes from the live XML.
  On the local host and in an agent it must lie under `LIBVIRT_CONSOLE_SOCKET_DIRS`, also after resolving symlinks.
  That directory is mounted read-only at the same path.
- **The run is checked** before and after connecting, so a stream never reaches a machine that restarted meanwhile.
- **Video.** For a viewer that takes H.264, `ScreenEncoder` (`console/screen-encoder.ts`) runs `rebroid-screen-encoder` with a second connection to the same socket, and `withContinuousUpdates` takes its pictures instead of QEMU's.
  The program is C, in `packages/libvirt-adapter/screen-encoder`; its header comment has the protocol.
  The Dockerfiles of the app, the agent and the console harness build it in the same stage, so change them together.
  A process without the program, such as one started with `pnpm dev`, sends QEMU's pictures.
- **Sound.** `SoundEncoder` (`console/sound-encoder.ts`) runs `rebroid-sound-encoder` in the same way, for a machine with a sound card and a viewer that lists `opusAudio`.
  It is built in the same stage.
  In the browser, `console-sound.ts` reads its messages through private methods of noVNC, so check it when you update noVNC.
- **Over SSH** all consoles of a host share one SSH session and open the socket as a forwarding channel, which the host's sshd may refuse.
  They have no video or sound.
- **Setup** (`console/console-setup-xml.ts`) edits the inactive XML: VNC on a socket, a USB tablet and, from libvirt 8.4 and QEMU 6.1, a `qemu-vdagent` channel for the clipboard.
  It applies at the next start and never restarts a machine.
  It leaves an agent channel that belongs to SPICE; `takeClipboard` moves that one, as a request of its own.
- **Guest tools** (`guest-tools/`) are volumes of a pool that an administrator approved, stored by host, pool and name.
  `setMedia` in the adapter changes only the disc of one CD drive, at once in a running machine, and adds a drive where there is none.
  A download streams from the link into a new volume and is approved when it is complete and is an ISO image.

**Sessions.** A browser opens a console in two steps.
`POST …/console/sessions` checks the caller, the machine and the limits (`VM_CONSOLE_*`) and stores a single-use session in memory for 60 s, bound to the user, host, machine and run.
The WebSocket at `/console/vm/sessions/:id` claims it and asks web who the browser is and what it may do.
What the sessions of consoles and container screens share is in `console-sessions`: `ConsoleSessions` takes each from its mint to the closed socket.
The VNC, RDP and SSH code of consoles is there too, and `virtual-machines/console/sessions` has the rest.

- A refused socket is upgraded and then closed with a reason, because a browser can read a close reason but not an HTTP status.
  Malformed, unknown, expired and used ids all get the same `denied`.
- `consolePolicyOf` is the one place that says what input passes, from the capabilities `control` and `clipboard` the session holds.
- Web is asked again every 10 s.
  A lost capability, session or account closes the console; a web app that does not answer closes it 60 s after its last good answer.
  Docker terminals follow the same rule through `monitorConsoleSession`, asking every 5 s.
- A console also closes when its machine stops, starts a new run or changes owner, and when the feature is turned off.
  The account revocation job of web closes the consoles of an account as its `vm-console` step.
- The orchestrator stops reading from the machine while the browser is behind, and closes the console only when the browser takes nothing for 30 s.

**Remote Desktop.** A session with `protocol: 'rdp'` uses the same steps, limits and checks.
Its protocol code is in `console-sessions/rdp`; `virtual-machines/console/rdp` finds the guest and keeps its certificate.
It needs both capabilities, because RDP input can't be filtered here.

- The adapter's `openRdp` dials port 3389 of the guest: only the address an administrator entered, or else up to three found through DHCP leases, the ARP table and the guest agent, and only on the machine's own MACs.
  The agent dials from its host, an SSH host through a forwarding channel, and the local host through the [stream relay](#container-workspaces).
- The orchestrator does the TLS handshake with the guest and copies the bytes without reading them, although it could.
  The browser signs in to the guest itself and never learns its address.
  The sign-in is encrypted on its own only when the guest chose CredSSP.
- A saved sign-in of the caller is chosen through `PUT …/console/rdp/sign-in`, for the entered address or for the found one.
  `rdp_address_changed` refuses a choice for an address that the person did not see.
  The mint carries the sign-in as for a [remote desktop](#remote-desktops).
- The guest's certificate is remembered in `virtual_machine_metadata`.
  After that another one closes the session with `identity_changed` until someone trusts it.
- In web only `rdp-screen.tsx` imports IronRDP, which needs `'wasm-unsafe-eval'` in the content security policy.

**Connections** are the remote desktops linked to a machine ([ADR-0012](docs/adr/0012-remote-desktops.md)).
They are a JSON column of `virtual_machine_metadata`, and their sessions run in the same service.
One without an address goes through the adapter's `openGuest`, which finds the guest as `openRdp` does and dials the given port from the machine's host.
An address that only the guest agent names is used only if the host's ARP table then shows one of the machine's own MACs there.
A typed one goes through the relay.
Every connection follows a workflow's hold on the input, SSH included.

**Workflows** drive a machine's screen through `VM_CONSOLE_AUTOMATION` (`virtual-machines/console/automation`).
A lease offers screenshots, keys, text, pointer and clipboard over one RFB client per machine, and can block the input of viewers.
Releasing it, or an abort, lets go of held keys and buttons before the connection closes.
`VM_CONSOLE_MAX_AUTOMATION` limits the machines held this way.

**Keyboard layouts** turn text into key strokes for a guest.
The tables in `@rebroid/rfb/keyboard` are [generated](packages/rfb/README.md#keyboard-layouts).
A machine's layout is a column of `virtual_machine_metadata`; null means `us`.

#### Inventory

The adapter lists and reads machines, networks, pools and volumes (`inventory/`) and turns libvirt's events into inventory changes (`events/`).

- **Round trips cost latency** on a remote host, so a read sends its calls together (`inventory/read-calls.ts`) and skips lookups by addressing an object by its UUID.
  `inventory/read-round-trips.spec.ts` holds the number of round trips of each read.
- **One machine per statistics call,** because one that hangs would hold up a call for several.
- **Machine XML is read without libvirt's secure flag,** so console passwords stay out of it.
- **XML that does not parse** still gives a listed machine, with a `warning`.
  The parser refuses any document type declaration and keeps comments, order and unknown elements when a document is written back.
- **Events keep libvirt's order per host.** A subscription that overflows its buffer closes the event connection, which then behaves like a reconnect.

**Disk images.** libvirt takes the format of a volume from its content, and a guest writes all of the content of a raw disk.
Such a disk can therefore pose as a qcow2 image that names a file of the host.
Before a volume is cloned or attached in a format other than raw, `assertImageStaysInPools` (`storage/disk-image.ts`) reads the headers of its chain and refuses it (`disk_image_unsafe`) unless every backing file is a volume of a pool.
The orchestrator also refuses a disk whose machine uses it as raw while the pool reports another format.
Call the check wherever a volume gets a new use.
XML that an administrator writes is not checked.

**Import of a domain XML.** `planImport` (`import/`) keeps the file as it is and changes only what would stop libvirt from defining it: its identity, firmware, emulator, machine type, screen and what this QEMU lacks.
Whatever else does not fit is a finding: a code with values, which web puts into words.
`importMachine` makes the plan again from the file and defines its result, so the page and the machine cannot differ.
The orchestrator decides whether the UUID and the MAC addresses of the file are free, because only it knows every host.
`harmless-parts.ts` is a table of what stays inside a machine, and the plan lists every part that is not in it.
When libvirt gets something new, add it to the table only if it reaches nothing outside its machine.
Neither the file nor its result is logged, because they can hold passwords.

`InventoryReadModel` (`virtual-machines/inventory`) keeps each host's objects in memory: built after a connect, then read again 250 ms after an object changed.
Every read says for each host whether its data is `available` and `stale`.
`VirtualMachineFeed` puts the caller's machines on the [live stream](#live-updates).

The BFF sends the caller in the header `x-rebroid-vm-user` and, for administrators, `x-rebroid-vm-scope: all`.
Anyone else sees only the machines they own: another machine answers `404`, and networks, pools and volumes answer `403 scope_forbidden`.
A controller made with `@VirtualMachinesController(path)` is behind the feature.

#### Ownership, limits and changes

**Rebroid's own data** about a machine is a row of `virtual_machine_metadata` per host and libvirt UUID: owner, display name, icon, color, tags, note, console settings and when it was last seen.
A machine created in Rebroid belongs to its creator; one created elsewhere has no owner until an administrator assigns one.
The task `clean_orphaned_vm_metadata` deletes rows whose machine has been missing for `VM_ORPHAN_GRACE_DAYS` (default 30), and counts only time in which the host was connected.
When a host is removed, its rows stay for the same time and only administrators may use them.

**Open-machine claims.** `virtual_machine_claims` holds a row for every machine that is not shut off.
A start takes its claim in the ledger's transaction against the owner's limit, and releases it when libvirt refuses for certain; after a timeout or a lost connection it stays until the machine is observed.
Everything else only observes, so a machine started outside Rebroid is claimed even over the limit.

**Changes.** `VirtualMachineLifecycleService` is the one way to change a machine.
It and every change of a network or pool go through `HostChangeRunner`:

- A change is admitted work, so a restore refuses new ones and waits for those running.
- Changes of one object run one at a time.
  A force off does not wait its turn (`runAtOnce`), since it is meant to end a change that hangs.
- Work that is already admitted and has to change a second object uses `runAdmitted`.
  Asking for admission again would block a restore.

**Activity.** `MachineActivityRecorder` reports each action to web's audit log with its actor: a user, a workflow, a scheduled task or "Outside Rebroid".
A libvirt event that no action of Rebroid explains counts as an outside change.
Changes made while a host is disconnected are not reported.
Reports wait in `virtual_machine_activity_outbox` and are sent in order until web accepts them; delivery is at least once, and web skips what it has stored.
Changes of networks, pools, volumes and hosts are recorded by web's Server Actions instead.

**Health and metrics.** The domain registers one `libvirt` health entry per host.
The metrics are `rebroid_libvirt_*` for calls and lanes, `rebroid_agent_*` for agents and `rebroid_vm_console_*` for consoles.

#### Running and testing against libvirt

**On a Linux machine,** add the test-stack override.
It mounts the host's libvirt directories and enables the local host; then turn the feature on in the console.
`TEST_LIBVIRT_DIR` and `TEST_LIBVIRT_QEMU_DIR` name other directories.
This drives the machine's real libvirt.

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml -f deploy/compose.test-libvirt.yaml up -d --build
```

For `pnpm dev` on Linux, set `LIBVIRT_LOCAL_HOST_ENABLED=true` in `apps/orchestrator/.env`, and `LIBVIRT_SOCKET_DIR` if libvirt keeps its sockets elsewhere.

**Without libvirt,** tests use `InMemoryLibvirt` from `@rebroid/libvirt-adapter/testing`, with several hosts, scripted outside changes, dropped connections and injected failures.
The contract suites run against it, against real daemons and through real agent connections on loopback.
`openConsoleWorld` (`virtual-machines/testing/console-world.ts`) adds a fake VNC server per machine, a fake web app and a client that plays the browser.

**Integration tests** are not part of `pnpm test`; CI runs each in a job of its own.
`CONTAINER_ENGINE` picks docker or podman.

- `pnpm test:libvirt-adapter` runs the `*.integration.ts` suites of the adapter against libvirtd in a container, with libvirt's test driver and no KVM.
  It builds the image of `packages/libvirt-rpc` when it is missing; `--no-build` requires it, and `--remove-image` removes it afterwards.
  The TCP connection it uses has no authentication and exists only in `testing/`.
- `pnpm test:console-integration` runs the `*.console-integration.ts` suites against libvirtd, QEMU without KVM, sshd and a tiny guest, built from `packages/libvirt-adapter/integration/console`.
  The suites run with the capabilities that `enrolment-command.ts` gives an agent, so change the two together.
  `--no-build` requires the daemon image, `--capture-fixtures` rewrites `packages/rfb/fixtures/qemu`, and `CONSOLE_HARNESS_DAEMON_IMAGE` and `CONSOLE_HARNESS_RUNNER_IMAGE` replace the image tags.

### Docker hosts

The Docker pages administer the engine Rebroid runs on and, through [host agents](docs/adr/0010-host-agent.md), the engines of other hosts.
Devices and images Rebroid builds use only the first.
[Container workspaces](#container-workspaces) reach the others through operations of their own.

- **`packages/engine-adapter`** has the engine's lists, single reads and changes as `EnginePorts`.
  `local-engine-ports.ts` implements them over one engine, in the agent and in the orchestrator.
  An agent's engine is reached through the same ports.
  The orchestrator joins them in `docker/hosts` behind `DOCKER_HOSTS`: `list()` names the hosts with their state, `remote(hostId)` gives one host's ports and its lists from memory.
- **Lists.** The agent's feed for the engine carries its state (connected with its version, or unreachable) and which lists may have changed, never rows, because all feeds of a host share one limit of bytes per minute.
  The orchestrator reads a list when someone asks for it and keeps it until a change, for 30 s at most.
  While its engine is silent the agent asks again every 5 s.
- **Routes** name the host: `platform/docker/hosts/:hostId/<kind>`, with `local` for Rebroid's own.
  Each page in web shows one list for all hosts, whose rows are keyed by host and id.
  The Host column and filter appear once there is more than one host, and one notice names the hosts that don't answer.
  Image builds and the engine's limits are there for `local` only.
- **Clean-up.** `DOCKER_CLEAN_UP_HOSTS` in `docker/prune` gives the clean-up of one host.
  `DockerCleanUp` decides what is unused and checks each thing again before it goes; `DockerPlatformPruneService` adds what only the own host knows, and `AgentDockerCleanUp` keeps more, because it cannot know it.
- **Tasks on several hosts.** A scheduled action for Docker is made with `DockerHostTasksService.action` in `docker-maintenance/hosts`, which reads the chosen `hosts` from the payload, works through them one by one and fails at the end with the names of those that did not do it.
  `defaultHosts` is what a task without a choice means: `own` for everything that removes something.
- **Errors.** A call fails with an `EngineError` whose kind says what went wrong; `engineRejection` turns it into an answer.
  `timeout` and `connection-lost` mean that a change may have run.
  The engine's own words go to the log of the process that asked it.
  The console shows its own text for a plain conflict or failure, so a route whose refusals tell the person what to correct waits for the change with `explainedChange`.
- **One host behind each seam.** A route asks for the host by id and does not check whether it is Rebroid's own.
  `DockerHostResourcesService.of(hostId)` in `docker-maintenance/hosts` gives what the Docker pages need of one host, from `OwnDockerHostService` or, through an agent, from `agentDockerHost`.
  `HostEnginesService.of(hostId)` gives the plain reads that updates, alerts and the resource history use.
  What only Rebroid's own host can do goes into the first of the two.
- **What is refused.** Each process hands its ports an `EngineGuard`.
  The orchestrator's keeps Rebroid from stopping itself and from cutting its services off their networks.
  The agent's refuses changes to its own container and to everything labelled as managed by a Rebroid.
  An agent in a container that can't find out its own id changes no containers and networks.
  A container of a machine other than an Android device can't be changed on the Docker pages while its machine exists.
  Restart, kill, pause, rename, update, edit, copy, connecting to a network and the terminal of ordinary containers go through `ordinaryContainer()`, which refuses devices, other machines, Rebroid's own services and a container it can't identify.
  `containerChangeRefusal` in `docker/containers/utils` decides all of this for the orchestrator's own host, start, stop, remove and disconnect included: Rebroid's own services can only be started, which repairs an installation.
  Environment values of managed containers are hidden before they leave the agent.
- **Connecting to a network.** `network-connect.ts` in the engine adapter refuses, on every host, networks that Rebroid manages, those of the host or of Docker Swarm, containers without networks of their own, and fixed addresses the network can't give.
  The check of an address is `fixedAddressProblem` in `@rebroid/core/contracts/docker-values`, which a form can use too.
- **What containers used.** `docker-maintenance/metrics` measures the running containers of every host every 30 s with `containers.usage` and files them under the name of the container, see [Resource history](#resource-history).
- **Updates of containers.** `ContainerUpdates` in the engine adapter runs in the process that has the engine, so a lost connection to an agent cannot leave one half done.
  It creates the new container under another name, stops and renames the old one, and removes that only after the new one stayed up or became healthy; any failure puts the old one back.
  `container-replacement.ts` builds the new container from the old one's inspect, less what the old image brought, and without a network it was detached from.
  A restart of that process in between can leave the old container under `<name>-before-<id>`.
- **Edits of containers** run in `ContainerUpdates` too, with the same phases, progress route and way back.
  An edit joins no running update or edit of a container and is joined by none.
  It pulls nothing, so it says nothing about the registry, and it creates the container by the name of its image.
  When that name belongs to another image by now, it is refused unless the request accepts that.
  `container-recreation.ts` decides what is refused, `container-changes.ts` applies the changes without the engine, and both also answer `containers.settings`, which a form starts from.
  A change that is left out, and every option that `settings` does not show, stays as it was.
- **Copies of containers** only read the original.
  `container-copy.ts` leaves out what two containers cannot share: fixed addresses, MAC addresses, aliases, the host name, the labels of Compose, networks that Rebroid manages and volumes without a name.
  The answer names each of them.
  Named volumes and folders of the host are shared with the original.
  A copy that cannot be finished is removed again.
- **Values of variables** in an edit or a copy never reach the audit log, a log line or an error.
  The engine's own words about a creation may quote them, so `recreationFailure` drops those words.
- **What registries said.** `ImageRegistryService` in `docker-maintenance/registry` keeps the digest of each image name by host and name, with its time, in memory.
  The states of images and containers are derived from it in `image-update-state.ts` at every list, so never store one.
  A container whose name another pulled image has now is `available` without a registry.
  A pull or an update made in Rebroid counts as an answer, a failed read keeps the last good one, and an answer about an image that has lost the name says nothing about the one that has it now.
  A registry is asked only when an administrator checks or turned the scheduled check on, by the engine of the host: 4 names at once, 10 s for each and 80 s in all, names in use first, and none whose answer is under 5 minutes old.
  The answer counts the names it did not reach in `notReached`.
  A name without a digest of its own repository was built on the host, as were Podman's `localhost/` names, and is never asked about.
  Docker's containerd store gives built images such a digest too, so there they end as `failed`.
- **Nothing updates by itself.** The scheduled task `check_image_updates` only asks the registries.
  A container is stopped and replaced only when a person confirms it.
- **Pulls** on another host join a running one of the same image and count as failed after 60 s without news.
  A restore waits only for pulls on Rebroid's own engine.

To add an engine operation, add the method to `EnginePorts` (`contracts/engine-ports.ts`), implement it in `platform/local-engine-ports.ts` and add its row to `operations/engine-operations.ts`: `read` (30 s), `change` (90 s) or a duplex stream, with the schemas of its arguments and result.
A missing row or a schema that doesn't fit the method does not compile.
The agent and the remote ports follow by themselves.
The patterns in `operations/args.ts` are a security boundary, because dockerode puts ids and names into request paths as they are.

### Container workspaces

A container workspace is a container with one app or a whole desktop that Rebroid streams ([ADR-0009](docs/adr/0009-container-workspaces.md)); the console calls it a container.
The `container-workspaces` module of the orchestrator owns it, on the engine Rebroid runs on and on the hosts of agents.
`feature.container-workspaces` is off by default, needs Docker and is `stop_active`.

- **Images** are pinned by digest in `catalog/workspace-images.ts`.
  When you change one, its `selkiesVersion` must be the one of the client in `deploy/app/Dockerfile`.
  A weekly workflow (`scripts/check-workspace-images.mjs`) compares both with the registry and shows whether there is a newer image.
  It changes nothing; run the script with `--write` to pin the newest images.
  A new app needs an entry there, its id in `workspaceImageIds` of `@rebroid/core/contracts/container-workspace-values`, a glyph in web's `workspace-icon.tsx` and a sentence in `containerWorkspaces.json`.
  An id is stored with each template and workspace, so never rename or remove one.
- **Templates** are what administrators configure (`WorkspaceTemplatesService`).
  Web sends the caller's groups in `x-rebroid-workspace-groups`, because only web knows them, and the orchestrator checks the offer at create and at every start.
  An admitted start copies what the firewall, the limits and the watch need to the workspace's row, before its size is admitted.
  The environment and the command go from the template straight to the engine and never to the row, a user's view or a log.
  The environment is sealed with the orchestrator's keyring in `sealedEnvironment`; a template whose environment does not open answers `settings: null` and cannot start.
  The name and the icon's color are copied only when a container is created, because its owner may change the color.
  Variables that Rebroid or the image depend on are listed in `isReservedWorkspaceVariable`, which is checked again when the container is created.
- **Lifecycle.** A create, start, stop or delete is admitted, claimed in the row and answered; the engine work goes on after that, and the page follows it on the live stream, whose events make web read the workspaces again.
  `WorkspaceWatchService` compares rows and engine every 30 s: it cleans up what a restart interrupted, removes what has no row, and stops a workspace nobody has watched for as long as its own limit says, else its template, else `CONTAINER_WORKSPACE_IDLE_MINUTES`.
  Web decides who may give a workspace a limit of its own (`container-workspaces:change-idle-limit`).
  Every start makes a new container with a new master token.
  The home volume stays when `keepHome` is set on the row.
  A clean run (`cleanRun`) leaves it alone and uses a temporary one.
  Without a kept home, or in a clean run, every path that ends a run removes the container and then the volume, before the row is settled as stopped, since nothing tries again after that.
- **Hosts.** `hosts/` has one `WorkspaceHost` for each place a container can run: Rebroid's own engine, an agent, and a removed agent, which refuses everything but forgetting.
  `WorkspacePlacement` chooses one in the transaction that admits a start, from the template's hosts, the zones and the free memory it asked for before.
  A workspace with a kept home goes back to the host of its row, where its files are.
  The row keeps the host of the last run, and every step after that asks this host and no other.
  The agent's side is `apps/host-agent/src/workspaces`, and the operations with their schemas are in `@rebroid/core/container-workspaces/agent-operations`.
  What makes the container is in `@rebroid/core/container-workspaces` for both, and the agent checks a request against it again.
  While an agent is away, its workspaces keep their last state, and the watch settles them when it is back.
- **Firewall of an agent's host.** The `host-agent` image started with `host-firewall` runs `apps/firewall-agent` with names of its own (`FIREWALL_BESIDE_HOST_AGENT`).
  Only the agent talks to it, over a volume that they share.
  It is required there, whatever `CONTAINER_WORKSPACE_ALLOW_LAN` and the firewall feature say.
  `enrolment-command.ts` starts it, and `pnpm test:compose` compares its rights with those of `firewall-agent` in `deploy/compose.yaml`.
- **Limits.** `WorkspaceQuotaService` counts workspaces, running ones, CPU and memory per user and the memory of the host.
  It refuses and never queues.
  A running workspace also counts as an open machine.
- **Network.** Each workspace gets a `/28` of `CONTAINER_WORKSPACE_SUBNETS` and a firewall policy with `blockHost`.
  A guard blocks the subnet until the policy is in place, and a start whose policy fails stops the container.
  Whether a workspace may run without the firewall is decided for each one: only with `CONTAINER_WORKSPACE_ALLOW_LAN` on, direct internet and no local addresses of its own.
  Turning the firewall off stops the others.

**Streams.** The console asks for a ticket (`POST /api/bff/container-workspaces/[id]/streams`) and hands it to the page of the screen (`deploy/stream-client`), which it shows in a sandboxed frame.
The ticket is good for 60 s and one connection, and only its digest is kept.
The page sends it as a WebSocket subprotocol, or as a bearer token for `session` and an upload, never in a URL or cookie.
The raw routes `/container-workspaces/streams/:id/{socket,session,upload}` admit it and ask web whether the account may have the stream, at the start and while it is open.
Web finds the account session by its id, because a sandboxed page sends no cookie.
The WebSocket must have the `Origin` of such a page, `null`.

The workspace gets another token for each stream, with the role `controller` or `viewer`, and the whole table is written again whenever it changes.
That token never reaches the browser.
The socket always closes with 4001, since the client treats other codes in its own way, and the page asks `session` for the reason.
`SELKIES_ENABLE_SHARING` keeps its default, on: without it a second person with control takes the screen over from the first.
Uploads are limited to 64 MiB each and four at once; the client's sliced uploads are refused.

**Input from programs.** Every container starts with a second token, `SELKIES_COMPUTER_USE_TOKEN`, which turns on Selkies' Computer Use interface for its holder alone; the master token does not open it.
`RunScreen` in `workflows/` is the screen, pointer, text and desktop input of a workspace on top of it: pictures come from the screenshot route, and each input is one `WorkspaceInput` of `@rebroid/core/contracts/workspace-input` that the relay translates (`apps/stream-relay/src/workspace-input.ts`), so a failure is never about a part of one.
While a run has the screen, its token in the table `holdsInput`, and the mouse and keyboard of people are ignored; `WorkspaceScreenHolds` keeps back what their page sends to change the size of the screen, and sends the last of it on afterwards.
A hold counts as watching, and ends when the workspace stops.
A container from an earlier release has no such token and takes input after its next start.
Selkies loses no input, but an app that is still starting or loading can miss clicks and letters: a workflow should wait for something on the screen first.

**Files and pictures.** Files go through web and need no open screen: `/api/bff/container-workspaces/[id]/files` lists a folder, `files/content` saves a file, always as an attachment, and `files/upload` sends one.
The orchestrator does all three, and the picture on the machine's tile (`screenshot`), at Selkies with the master token and through the relay.
None of them counts as watching.
The previews that lists show of any machine are made in `common/screen-preview.ts`: a WebP whose longest side is 640 pixels for a desktop and 480 for a phone.
Never send a list the full picture.
`ScreenPreviewCache` gives those of virtual machines and workspaces to everybody who asks within 30 seconds; check access before asking it.
Decode and shrink pictures with `sharp`, which works on other threads: the orchestrator's own thread relays every console.
Files need the permission to control the screen, and `uploads` and `downloads` of the template set `SELKIES_FILE_TRANSFERS`.
An upload holds up to 64 MiB, and a workspace takes four at once.
A name that is taken gets a number, except where downloads are off: then the workspace does not list what it has, and the file replaces the old one.

Paths are always below the home folder, `/config`, and the console opens `Downloads` in it.
`files/workspace-paths.ts` decides how far up a caller may go.
The whole home is only for the owner, while downloads are on and the desktop is not locked down (`HARDEN_*`, `DISABLE_OPEN_TOOLS`, `DISABLE_TERMINALS`, `DISABLE_MOUSE_BUTTONS`).
Everybody else with control gets `Downloads` alone, and the answer says so in `root`.
A container that was started before the home folder was shared serves only `Downloads`.
That is read from the environment of the running container, so it changes with its next start.

**Images.** `OfferedImages` in `catalog/` joins the images of the release (`workspace-images.ts`) with those of the added registries, whose files are stored in `container_workspace_registries` and kept in memory.
An image of a registry has the id `<registry>:<image>`.
The format of the file is `workspaceRegistryFileSchema` in `@rebroid/core/contracts/workspace-registries`; unknown fields are ignored, so add new ones as optional.
The maintenance tasks in `maintenance/` remove images that an earlier release brought, and download the ones that templates offer.
Neither reads a registry's file.

Sessions use `console-sessions`: at most 4 for each workspace, 4 for each account and 64 in all, for 12 hours.
A browser that takes nothing for 30 s is cut off.
An account change runs the revocation step `container-workspace`, and a deleted account's workspaces lose their owner in the step `container-workspaces`.
Metrics: `rebroid_workspace_streams_open` and `rebroid_workspace_stream_{mints,opens,closes,bytes,paused_seconds,token_failures}_total`.

**Stream relay.** `apps/stream-relay` runs unprivileged and read-only in the host's network and listens on a Unix socket.
It serves `GET /v1/health`, `PUT /v1/workspaces/tokens`, `POST /v1/workspaces/upload`, `GET /v1/workspaces/{screenshot,files,file}` and the upgrades `/v1/workspaces/stream`, `/v1/guests/rdp` and `/v1/remote/tcp`, behind a shared secret.
Its address checks are the only thing between a caller and the host's network.
A workspace must be a container address in the configured ranges.
A guest must be a unicast address that is neither the host's nor in those ranges, and only port 3389 is dialled.
A remote desktop ([ADR-0012](docs/adr/0012-remote-desktops.md)) is the one target that a user chooses freely, name and port included.
The relay resolves the name itself, dials only addresses it has checked, and also refuses the networks of the container engine, cloud metadata addresses and IPv6 forms that hold an IPv4 address.
These checks are in `@rebroid/core/relay`, because host agents run them too.
These connections have 64 places of their own.
Keep the refused ranges and bridge names equal to those in `packages/libvirt-adapter/src/guest`, which agents use.
Don't add another such target.
The orchestrator's `stream-relay` module is its client.
Without `STREAM_RELAY_SOCKET` container screens, typed addresses that connect from this server and RDP to local guests are unavailable, and nothing else is.

#### Remote desktops

The `remote-desktops` module of the orchestrator owns the standalone ones: rows of one account, and sessions on the raw route `/console/remote/sessions/:id`.
`feature.remote-desktops` is off by default and `stop_active`.
Rebroid knows nothing of the computer behind one, so there is no state, no picture and no live event.

- **Protocols.** `serveRdp`, `serveVnc` and `serveSsh` in `console-sessions` sign in and relay, for these and for the connections of virtual machines.
  The messages of the browser before and beside the stream are in `@rebroid/core/contracts/remote-desktop-values`.
  An encrypted private key is decrypted in a worker with limits on time and rounds, because the key decides how much work that is.
  ssh2 cannot sign in with an OpenSSH certificate, so `ssh/ssh-certificate.ts` reads one and signs with its key.
- **Saved sign-ins.** `saved-sign-ins` keeps the profiles of an account and which one each account chose for which connection, with the endpoint it was chosen for.
  A choice counts only while the connection still has that endpoint.
  The endpoint of an SSH connection includes its start command, which `sign-in-needed` also carries, so the form shows what the sign-in is about to run.
  A page may be out of date: `useRemoteSignIn` goes by the command of the session, and asks again instead of resending what was typed for another one.
  The sign-in is read when a session opens, and `serveVnc` and `serveSsh` use it instead of asking.
  For RDP the answer of the mint carries it.
  After a refusal the browser mints with `askSignIn` until another one is chosen.
  The sign-in form can save what is typed: `useRemoteSignIn` does it once the screen opened, through the same endpoints (`connection-access/save-typed-sign-in.ts`), and `guestChecksSignIn` tells it whether an RDP guest checked the sign-in at all.
- **Files.** `SshFiles` in `console-sessions/ssh` serves the home folder over SFTP on the client of an open terminal, and opens the channel with the first request.
  The session services find it by session, target and account, so it ends with the terminal.
  Web audits each download and upload with its path.
  A linked SSH connection also opens for its files alone (`filesOnly`, `serveSshFiles`): it signs in the same way, and its socket stays open without a terminal.
  `RemoteFiles` in `shared/ui/remote-screen` holds one, in the frame of the machine's page.
  RDP needs no server for it: IronRDP's `RdpFileTransferProvider` moves files over the clipboard channel, in the browser.
  `shared/ui/shared-folder` is the drive of an RDP session: a file system in the page's memory that answers IronRDP's drive requests, in the order they come.
  It takes the computer's input as untrusted, with limits on bytes, entries and names.
  `shared/ui/file-browser` is the browser of files for every kind of machine, and shows only what its `FileSource` can do.
  Android has its own source.
  `MachineFileBrowser` in `shared/ui/machine-files` makes one from any machine that answers with `@rebroid/core/contracts/machine-files`: SSH sessions and containers.
- **Identity.** `OfferedIdentities` remembers what a server showed for 10 minutes, so that a person can only trust a certificate or key that was really offered.
- **Reasons.** `identity_changed` and `sign_in_refused` are never retried by the browser, or it would lock accounts and hide an attack.
  Nor are the reasons that another attempt cannot change, such as `remote_own_address`: `unavailableClosures` in web lists them.
  The relay names the problem (`RemoteDesktopProblem` in core) and never the address, and the session closes with `remote_<problem>`.
  `remote_target_not_allowed` and `remote_target_unreachable` are for when nobody can say more.
- **Rebroid's own server.** Callers of `openRemote` pass the protocol of an address that a person typed, and for SSH `StreamRelayService` sends the relay the port that an administrator allows.
  An address that a guest reported comes without a protocol, so no guest can lead to the server.
- **Agents.** `RemoteHostsService` knows where the standalone ones can connect from, and opens every connection: through the relay for `local`, and through `remote.connect` of an agent for any other host.
  It follows only the agents with `remoteDesktops` on, and ends the sessions of one that is turned off.
  The host is in the endpoint of attempts, saved sign-ins and trusted keys, and left out for `local`, so that what was saved before agents still counts.
  The agent's side is `apps/host-agent/src/remote-desktops.ts`.
  It refuses without the network of its host, because it cannot know the addresses of its server then.
  `connectsFrom` in the answers has the state, for the account that asks.
- **Diagnostics.** `checkRemoteComputer` goes as far as a sign-in would start, with the code that sessions use, and says at which step it stopped.
  It counts as an attempt.
  `RecentAttempts` keeps the last ten of each account and computer in memory only, with the ways to sign in that an SSH server offered.
  Web shows both with `shared/ui/connection-diagnostics`.
- **The form** in `shared/ui/remote-desktop-form` is one for standalone and linked ones.
  A `MachineLink` holds what a virtual machine changes about it, such as an address that its host finds.
- **Shared with virtual machines.** `RemoteComputers` in `console-sessions` serves a computer behind a remote desktop, for these and for the linked ones of virtual machines: it counts failed attempts for each account and computer, decides what a failed connection says, and keeps the files of open terminals.
  `startRemoteExchange` has the talk with the browser for each protocol.
  Who may open a session, and what else ends it, stays with each module.

### Adding a capability

A capability is a part of Rebroid with its own switches and pages, such as Docker or virtual machines.
What both apps share about one is in one file in core, from which the flags, setup choices, shutdown items, audit checks and log services are derived.
The rest registers with the platform.
`container-workspaces` is the most recent example.

1. **Core.** Add `packages/core/src/capabilities/<name>.ts` with `defineCapability` and a line in `index.ts`, after the capabilities it depends on.
   Its permission ids go to `packages/core/src/access/permissions.ts`, and its requests and answers to `packages/core/src/contracts/<name>.ts`.
2. **Orchestrator.** Add a module, import it in `app.module.ts` and register what it has from the module's constructor: `RAW_ROUTES`, `BROWSER_FEEDS`, `HEALTH_CONTRIBUTIONS`, `SECURITY_AUDIT_CONTRIBUTIONS`, `SCHEDULED_TASK_ACTIONS` (each action names the feature it is listed under, if it belongs to one, and checks it itself; one that asks the internet sets `waitsForSetup`, so that it does not run before the first setup is finished), `ALERT_SOURCES` (see [Alerts](#alerts)), `OPEN_MACHINE_LEDGER`, `NETWORK_POLICY_TARGETS` (its containers get firewall rules), `MANAGED_RUNTIMES` (its containers belong to a machine, and the image cleanup keeps the digests in its `imagesInUse`), `SETUP_STATE` (what people set up, so that no backup is restored over it from the setup screen), `RESTORE_MACHINES` (its machines that run from Rebroid's state, which a restore stops first), `MACHINE_DEFINITIONS` (what its hosts keep and Rebroid does not, which a backup takes along as files), `WORKFLOW_TARGETS`, and a shutdown handler for its feature.
   A machine with a screen makes its own `ConsoleSessions` and opens every session with its `serve`.
   Add the module to the rules in `.dependency-cruiser.cjs`.
3. **Web, shared.** Describe the feature and its setup choice in `shared/capabilities/<name>.ts` and `index.ts`: icon, group, order, message keys, its guide (`docs`), what it needs from the Compose file (`deployment`, by the names in `shared/model/deployment/compose-parts.ts`), and what a backup holds and leaves out of it (`backup`).
   The compiler refuses a feature without a presentation.
   Then add the groups to `features/platform/features/feature-presentation.spec.ts` and each permission to an area in `shared/permissions/access-areas.ts`, with the levels that grant it, what it needs and what to think about before granting it.
   Tests compare what it needs with the checks beside it, and find a permission without an area or without its texts in `settingsUsers.json`.
4. **Web, pages.** Add an area in `shared/navigation/areas` and its pages, a search source in `server/search/sources`, and a new search area to `shared/contracts/workspace-search.ts` with its name and icon in `shared/ui/workspace-search`.
5. **A new kind of machine** also needs a line in `shared/model/machines/machine-kinds.ts`, an inventory in `app/(protected)/(standard)/machines/(inventory)`, its actions in `shared/ui/machine-actions` with a case in `useRecentMachineActions`, and its reads in `server/shortcuts/machines.ts`, so that a shortcut can open it.
   A new kind of shortcut target also needs a web migration, because `workflow_shortcuts` lists the kinds it accepts.
   When workflows run on it, it needs the following as well.
   The compiler finds most of these places, but not the ones that compare with a single kind, so search for `container-workspace` too:
   - in `packages/core/src/automation`: `targets`, `machine-types`, `stored-target` and `target-capabilities`, and the kinds in `contracts/automation-runs`;
   - in `automations` of the orchestrator: `targetKind` of the run and trigger entities, `runner/automation-target-request`, the event repository, the grid query and the run history, and the texts under `on` of the steps that differ on it;
   - in web: `server/orchestrator/automations` (`target-permissions`, `run-targets`, `target-audit`, `shortcut-execution`), `shared/ui/automation` (`workflow-machine`, `workflow-target-field`), `shared/model/workflows` and the editor's `steps/shared/workflow-machine-type`;
   - for tokens: a scope in `shared/contracts/api-token`, `server/public-api/target-input`, and `server/mcp/machines` and `steps`.
6. **Copy and guides.** Messages in every language, and the operator guides.

### Automations

Workflow runs live in `apps/orchestrator/src/automations`.
A target is an Android device, managed or external, a virtual machine, a container workspace or a Docker container that does not belong to Rebroid.
A workflow can also run on no machine.
[ADR-0011](docs/adr/0011-workflow-targets.md) and [ADR-0016](docs/adr/0016-workflows-run-management-actions.md) have the reasons.
On a virtual machine a workflow can switch it, read and wait for its state, take, revert to and delete snapshots, and use its screen, mouse, keyboard and clipboard.
On a container workspace it can switch it, read and wait for its state, and use its screen, mouse and keyboard.
On a Docker container it can only switch it, read and wait for its state, read its log and run a command.
A Docker container takes only a run that an administrator starts, by hand or with a shortcut, or that a schedule starts.
Webhooks never do.
The public API does only when the access rules allow it (`server/persistence/access-rules-repository.ts` in web), and the token has `containers:use`.
AI runs are for devices only; single steps can also be tried on a virtual machine.

The runner finds the provider of the target's kind in `WORKFLOW_TARGETS`, which the `workflow-targets` module owns.
Android's is `AndroidWorkflowTargetProvider` in `android-apps/workflows`, the one for virtual machines is `VirtualMachineWorkflowTargetProvider` in `virtual-machines/workflows`, the one for container workspaces is `ContainerWorkspaceWorkflowTargetProvider` in `container-workspaces/workflows`, and the one for Docker containers is `ContainerWorkflowTargetProvider` in `docker-maintenance/workflows`.
A provider:

- throws in `admit` when the owner's run cannot have the target, and checks its feature again before it works on one;
- sets `authorizeBeforeAdmission` when `admit` would tell an account about targets it may not use, so that web is asked first, also before a schedule is saved;
- authorizes only through the `authorization` it is given, and passes work that a cancellation has to wait for to `admitWork`;
- answers in `find` who owns a target outside a run, for its run history and for requests that name a device; a kind without owners leaves it out;
- checks in `use` that the target is still the one it prepared, and runs the operation against that one;
- gives the target up when the account loses it: `holdsDuring` makes waits and logs go through `use` as well, and `confirm` checks once more before the run may succeed;
- touches in `release` only what this run holds, because after a cancellation the next run may already have the target.

The kinds that Rebroid does not start for a run share two modules in `workflow-targets`.
`holdHostedTarget` authorizes the run, checks the machine around each operation and gives it up: a provider only says how to check its machine (`assertHeld`) and how to make its ports (`open`).
`waitUntilReached` has the time limit and the pauses of a wait for a state: a provider only says how to look.
Android has its own, because it starts devices and has profiles.

What a kind is called and how a table keeps its machines is in core: `targetNouns` in `automation/machine-types` and `automation/stored-target`.
Both apps take them from there, also to name a machine in the activity log (`auditedTarget` in web).

**Starting a run** is decided once on each side.
In web, everything that starts a workflow or saves something that will, asks `admitStart` (`server/orchestrator/automations/start-admission.ts`): a person, a schedule, a webhook, a shortcut and a token.
In the orchestrator, `AutomationRunAdmissionService` checks the features, whether the workflow may run without a person, the inputs, the target and its steps.
It stores nothing.
The runner stores what it admits and starts it; a webhook delivery stores all its runs in one transaction with the delivery and then has the runner `dispatch` them.
Add a rule about starting there, not in a caller.

**The console of a virtual machine in a run.** `RunConsole` (`virtual-machines/workflows/run-console.ts`) gives a run the screen, pointer, text, desktop input and clipboard ports over one lease of `VM_CONSOLE_AUTOMATION`.
The first step that needs the console takes it, always at 1280×800.
From then until `release`, `ConsoleAutomationState.blockForRun` keeps the input of viewers out, also while the machine is off and has no connection.
A shutdown, start, force off or revert that the run sent itself may end the lease, and the next step takes a new one.
When something else ended it, one step fails and says so.
When access ended it, viewers may type again at once, because the next step is authorized first.
Input whose lease ends midway is `uncertain`.
A run with such a step is refused in `prepare` when the console is not set up.

**A container workspace in a run.** A run acts for the owner of the workspace alone, also for an administrator.
It is stored with the constant host `container-workspaces` (`containerWorkspaceHostId`).
A start asks web for the account's open-machine limit and its groups, because the template is checked again.
Start, stop and restart wait until the workspace is in the new state.
The run takes the screen with its first step that needs it, and again after a restart.

**Text on a screen.** `android.*Text` steps read the UI tree of a device.
`screen.*Text` steps (`commands/screen-text-automation-commands.service.ts`) read a picture with OCR, so they work on every target with a `screen`, and are named apart because OCR is less exact.
`vision/screen-text.ts` decides what matches and where to click.

**Machine type.** A definition declares at most one machine input, always required, with the type `android`, `docker`, `virtual-machine` or `container-workspace` (`@rebroid/core/automation/machine-types`).
Without one the workflow runs on no machine, and its run holds the workflow itself, so that it runs once at a time (`NoMachineTargetProvider`).
Such a run, schedule or listener is stored with the constant host `no-machine`, and `storedMachineOf` reads it as no machine.
`machineTypeTargets` names the kind of target of each.
The declared type decides where a workflow runs, never its steps.
`readStoredAutomationDefinition` and the normalizer turn format v2 into v3 when a definition is read or sent (`definition-upgrade`); stored text is not rewritten, because webhook listeners keep a hash of it and would refuse deliveries until somebody reviews them.
Read text and secret inputs through `valueInputs`, so that the machine never counts as a value.

**Management steps.** Web does every step that starts with `rebroid.`, because only web knows the rules and the permissions of an account.
The orchestrator sends it through `ManagementGateway` and reads a stream of lines (`automation/management/act-contract` in core).
A step without a last line is `uncertain`: it is never sent again, and a run that comes back to it fails.
A change is followed to its end, also when its step timed out or the run was cancelled, because the run has to know what it created before it cleans up (`RunManagement`).
What a run created is stored in `createdJson` as soon as web answers.
A step that deletes or replaces the machine of its run says so in `heldMachine`, and `HeldTarget` then gives the machine up or takes it again.
When such a step names another machine, `MachineClaims` keeps runs off it until web has answered, because nothing in the database reserves it.

In web, `server/automations/act` does the step: it reads the account, its token and the limits again, runs the operation of the public API and follows its work.
The step is made from the operation (`server/public-api/steps`), so a new operation of the public API is a step without a line of its own.
`management-steps.spec.ts` asks for what it cannot know:

- what a field or a part of the path names (`resources.ts`), or that it is only a value;
- how work that goes on after the answer ends (`follows.ts`), for an operation that answers 201 or 202;
- what it creates and how that is removed, and what it does to the machine of a run;
- that a field with a password is marked as secret.

The orchestrator and the editor know the actions from `actions.generated.ts` in core.
Run that spec with `-u` after you changed an operation, and commit the file and `step-names.txt` with it.
A name that is gone fails the spec, because saved workflows use it: keep the old one in `renamedSteps`.
Every action, field and option needs its words in `managementSteps.json`; the console shows an action nowhere by its technical name (`workflowStepMessageKey`).
A form is made from the fields, and `form-layouts.ts` only orders those of common steps.

**Limits of schedules and webhooks.** `shared/model/settings/run-rules.ts` has the rules, their defaults and what a webhook can never do.
They are the rules for assistants, without those that no management step has.
`assertWithinRunLimits` checks them when a schedule or a listener is saved and before each step.
The limits and what assistants can do share their rows (`shared/ui/rule-areas`).

**The end of a run.** The steps of the `always` block run after success, failure and cancellation, but not after a restart or a cancellation before the first step.
They also run when the run could not get its machine, and those that need it are skipped and say so.
A schedule or a webhook that is refused its machine before its run is stored, because the host is away or the machine is busy or gone, stores a run that holds only itself and does only these steps (`admitRefused`).
It does none of them while another run of the same workflow has that machine, whose work they could undo.
A machine whose feature is off stays a skip of the schedule without a run, and a person or a token that starts a run gets the refusal at once.
A failure there fails a run that went well and never replaces an earlier reason.
Cancelling a second time ends them, also when it comes before they began.

**Runs in a run.** The block `machines` and the step `workflow.run` start runs of their own, one after another, and wait for them (`child-run-steps.service.ts`, `startChild` of the runner).
Such a run has `parentRunId` and `parentStepId`, goes through the admission of every run when its turn comes, and keeps the trigger, token, webhook and assistant mark of its parent.
It never gets a machine that a run above it holds, and runs stand in each other at most five levels deep.
On a machine of a block it runs the steps of the block as a definition for that type, with the inputs and step outputs of its parent.
Another workflow has to belong to the same account, and a webhook never starts one, because only the text of its own workflow was approved.
Without a machine such a run holds itself and not its workflow, so that two parents can run the same one.
Cancelling a run cancels the one it waits for, lets that clean up first, and a second time ends that clean-up.
Lists leave these runs out unless they are about one machine, and the history deletes them with their parent.
`RunManagement` knows what every run of the family created, so that each can delete it and the run page shows that.

**Assistants.** What an assistant changed last, a workflow, a schedule or a listener, names it in `changedByAssistants`, and its runs keep to what that assistant may do, whoever starts them.
A run that an assistant starts of what another one changed names both and keeps to both (`@rebroid/core/access/assistant-mark`).
The row of an assistant stays after it is disconnected, without its token, because of these marks.
Only a person who saves it in the console lifts the mark, and turning a schedule on or off is no such save.

**What a workflow can delete.** `workflowDataLoss` in core lists the steps that can lose data, with their objects as far as they are known before the run.
The console shows that list where a person schedules the workflow, adds it to a webhook or starts it, and nowhere else.

**Draft with AI** makes two requests (`automations/ai`): the first gets the names of all steps and picks those that fit, and the second gets the schemas of these alone.
The model also gets the open workflow.
`withoutInventedObjects` empties every field with an object that neither that workflow nor the person named, so a draft can be incomplete, and the editor then lists what to fill in.

**Schedules.** Each schedule holds its own target in `targetKind`, `targetHostId` and `targetDeviceId`; no kind means a device, as in older rows, unless the host is `no-machine`.
Read and compare it through `automation/stored-target` in core, which includes the host.
A container is named by its name, under the host `container-engine`, so its schedule goes on after the container is recreated.
Profiles and the start policy are for devices only.
A tick goes through `enqueue` like a run by hand.
Like a webhook delivery, it passes `unattended` to `admit`, so that the provider also refuses a target it cannot reach now and says why.
The reason stays on the schedule, and the tick is not repeated.
The console reads it as described for run failures below.
A schedule whose target is gone can still be renamed, turned off, given another machine and deleted.

**What a step needs.** Every command names in `needs` the capabilities it uses, and its `execute` gets the ports of those and no others; the compiler checks it.
`needs: []` works on every target.
`@rebroid/core/automation/target-capabilities` lists what each kind offers, which permission each capability takes on it, which states a workflow can wait for and which kinds are for administrators only.
A capability takes the permission that the same action needs outside a workflow, so a step that needs another one gets a capability of its own: `files` reads and writes, and `manage-files` deletes.
Without a permission it does not compile, except on containers and for `ai`.
`requiredPermissions` of a command is only for what it needs on every kind.
Add a new Android step to the list in `automation-command-registry.service.spec.ts`, which names the permissions of each.
That spec also writes the names of all steps of the orchestrator to `native-steps.txt` in core: run it with `-u` after you added one, and commit the file.
`native-steps.spec.ts` in web then fails until the editor has a group, an icon and a form for the step, and texts in every language.
A definition with a step that does not work on its type is refused when it is saved.
A run on a target of another type, or whose steps need more than its target has, is refused when it is queued and again before it is prepared, with the names of those steps.
A connected device offers less than a managed one, so it has its own column there.
Three rules on its values stay in `externalDefinitionIssue`: a package name, no rotation and no ADB shell for AI.

**Android in the engine.** The runner, persistence, triggers and webhooks know no kind of machine; `pnpm boundaries` keeps Android out of them.
Only the commands, request DTOs and egress routes that are Android's own use the contracts of `android-apps`, and `android-apps` never imports the engine.

**In the console,** the Workflows tab of every machine is `shared/ui/automation/machine-runs`, which gets the address of the runs, the control that starts one and what a step is tried on.
`shared/ui/automation/workflow-machine.tsx` turns a target into its link and artwork, with one case per kind.
A run names its kind in `targetKind`, so do not treat every run that is not external as a device.
A run, schedule or listener without a machine has no target in the DTOs, so handle that case wherever one is shown or filtered.
The page of a run shows its child runs inside the step that started them, and what it created; a child shows its own on its page.
The run picker reads its machines from `server/orchestrator/automations/run-targets.ts`.
The editor shows only steps that work on the workflow's type (`WorkflowMachineTypeContext`), also while that type's feature is off.
A step that the account cannot use stays in the list and says why.
A step says in its command what it does, and under `on` what is different on a kind of target: its text, and whether it can lose data.
Read it with `stepOn` (`@rebroid/core/automation/step-on`), never from `description` alone.
The console keeps the translations under `catalog.actionDescription` and, for a kind, such as `catalog.containerActionDescription`; a test compares the English ones with the commands.
Containers are read for administrators only; a page waits three seconds for a silent engine, and says that it could not load them.
The line of a command becomes its argument list in `shared/model/command-line.ts`.
`@rebroid/core/automation/run-failures` holds everything that a run, a schedule or a webhook delivery can say about why it did not start or go on.
They store the text, and `runFailureOf` reads the reason back, so that the console can say it in its own language (`sharedUi.runFailure.reason`).
When you change a text, keep the old one there for the records that have it.

Every kind must keep these guarantees:

- **One active run per target.** The run row is the reservation: a partial unique index allows one `queued` or `running` run per target.
  A virtual machine is its host and UUID together, so the same UUID on two hosts is two targets.
  A container is its name, and `targetAttachmentId` holds the id the run is bound to.
  The row and its `run.queued` event commit in one transaction, together with the read of an external device's attachment, and only the caller that wrote the row dispatches it.
  A second run is refused with 409.
  A shortcut, API or webhook request that repeats its key starts nothing new and gets the first result.
- **Authorize before preparing.** Admission checks the features and inputs.
  Before any device work, the provider has the engine ask web (`POST /api/internal/automations/authorize`) whether the owner may run this definition on this target, and whether it may start or connect it.
  It asks again after a start.
  A device is authorized again before each command that touches it, a virtual machine or a container workspace before every command, so a run that only waits does not keep a machine its account has lost.
  A run therefore fails at its next command when web does not answer.
  When the owner lacks a permission for a step, web answers with both, and the run keeps them in its text (`stepRefusedMessage`).
  `web` checks the account's permissions for the steps on that kind of target; who owns a virtual machine or a workspace is checked by its provider, and only its owner's workflows may use it, also when an administrator starts one.
  A Docker container has no owner, so web asks for an administrator, whatever the steps do, and the provider asks before every step, also one that only decides or waits, and after a command.
  An API token is let through there only with `containers:use` and while the access rules allow it.
  On a virtual machine a token needs `virtual-machines:use`, and on a container workspace `container-workspaces:use`, besides the scope of the operation; both are checked again before each command.
- **Reach containers through `DOCKER_WORKLOAD_CONTAINERS`.** `on(hostId)` gives the containers of one host.
  On Rebroid's own it refuses Rebroid's own containers (`docker/utils/protected-container.ts`) at the turn of each change, after the wait for the engine, and refuses commands in containers that have access to the host.
  On another host the agent refuses both (`ContainerCommands` in `packages/engine-adapter`), because what the orchestrator read before may have changed by then.
  A target stores its host in `targetHostId` (`containerHostColumn`).
  A command is a list of arguments.
  The engine cannot end one, so a time limit or a cancellation only stops waiting for it.
  A stop or restart can take minutes, so it frees its place in Docker's mutation queue once it was sent (`freePlace`): devices and a force off go on, while a prune and later changes from workflows wait for its answer.
  Before each change the account is authorized again at its turn.
- **Say what a step left behind.** When a step's own time limit passes, a port that already sent something rejects with `StepExpiredError`, which says that it may go on.
- **Change a virtual machine through its own services.** A step uses the lifecycle and snapshot services with their queue, claims, open-machine limit and activity log, and the owner's limit is read right before a start or a revert.
  A snapshot step reads the machine first, so `beforeSnapshotChange` says when something is sent: a run canceled before that changes nothing.
  A step always acts as the owner of the machine, so a revert that would change hardware only administrators set is refused, also when an administrator starts the run.
  A change is never sent twice.
  When its answer is lost, the step fails as `uncertain` and says that the change may have run.
- **Bind to the target that was prepared.** The run captures the target's identity (container and start time, or the verified attachment), and each command runs against exactly that identity.
  A replaced or restarted device fails the run.
  A virtual machine stays the same target through a restart, because its steps restart it.
  A container does too, and another one with the same name fails the run.
- **Order events.** A state change and its event commit together, as do a step result and its event.
  Each event takes the next sequence number of its run.
  A run moves from `queued` to `running` and then to one final state, or straight to a final state when it never starts.
  A final state is never overwritten.
  Browsers get a change notice and read the stored events after a sequence number, so live view and replay show the same order.
- **Cancel completely.** Cancelling aborts the run, waits for target work already sent, puts changed egress routes back and only then writes `canceled`.
  The target stays reserved until that is stored.
  When this takes more than 20 seconds, the cancel request is answered with the run as it is, and the run ends later.
- **Never resume after a restart.** On start the orchestrator puts egress routes back and marks every queued or running run as failed.
  A backup restore does the same.
- **AI acts on fresh evidence** (`ai/`).
  An action names the observation it was decided on and is refused when that is out of date.
  The screen is observed again after each action that can change it, and without a new observation the run ends as blocked.
  Success must cite evidence seen after the last action.
  Raw ADB shell access is limited to a read-only list and refused in every run a person didn't start by hand.

Writes to runs and their events go through one queue, `AUTOMATION_WRITE_QUEUE`.
Inside it, call the `...InTransaction` methods; a nested `run` waits for itself.

### AI assistants (MCP)

`POST /api/mcp` in `web` lets an AI assistant use machines with a token of its own kind.
[ADR-0013](docs/adr/0013-mcp-server.md), [ADR-0015](docs/adr/0015-assistants-manage-within-rules.md) and [ADR-0017](docs/adr/0017-assistants-have-their-own-access.md) have the reasons.
`server/auth/assistants.ts` connects assistants and checks their tokens, and the public API refuses these.
`server/mcp/handler.ts` is the only file that knows the MCP SDK.
`access.ts` lets a request in, `tools.ts` lists the tools and writes the audit entry of each call, and the other files hold the tools.

- **A new workflow step needs no tool.** `list_steps` offers it by itself.
  Give its command `losesData` when what it changes can be gone for good, under `on` when that is so only on some kinds of target.
  When another feature than the target's does the work, name it as `feature`: MCP leaves the step out while that is off.
  It also leaves out steps that need `ai` while AI is off.
- **Seeing a machine.** `look` takes a screenshot, or reads the text with OCR, without an AI model, or both.
  With both, the run goes on when OCR does not answer.
  The assistant does its own seeing.
- **Runs of a token.** A run holds the token that started it (`apiTokenId`).
  Without the rules for workflows, `get_run` and `cancel_run` reach only the assistant's own runs of steps.
- **A run of steps has no stored workflow.** `startSteps` checks the account, the token and the shell rules, and the orchestrator asks web again as for any run.
  With `endWithPicture`, which `act` sends when a step uses the screen, the orchestrator takes a picture after the last step.
  It leaves it out when the machine is off by then, and the picture never fails the run.
  After a failed run `act` starts a run of its own for the picture.
  The last picture comes from `GET /automations/runs/:runId/picture`, made smaller.
  Everybody else gets a run without its pictures.
- **Limits of assistants** are in `shared/model/settings/access-rules.ts`.
  `assertShellRules` applies them to steps that run a command, in `act` and in workflows.
  What an administrator can allow assistants is in `assistant-rules.ts` beside it, and `server/orchestrator/automations/assistant-rules.ts` applies it.
  What a person gives one assistant (`assistant-access.ts`) only takes away from that.
  Every check takes the account together with its assistants (`AssistantSubject`), so that all of it holds.
  An assistant that is unknown or gone is allowed nothing, except for the mark `unknown` of older records, which keeps to the limit for all.
  A test asks of every new step which rule it belongs to.
- **Actions.** `actions.ts` makes them from the operations of `server/public-api`, so a new operation is an action too.
  Its `assistant` says which rule it needs, what it is called and whether it can lose data.
  Use `when` for an operation that does several things, `also` for a field that does more than the action, `administrator` and `permissions` so that only accounts that can use it are offered it, and `secret` when its answer must not be kept.
  The operation itself still checks everything: these fields only decide what is offered.
  An action is a step of workflows too, see [Automations](#automations), and a test asks of every new tool what a workflow has for it.
  Do not pass `request.signal` to one that changes something: the failure of a caller that hung up would be the answer to its key for a day.
- **Scopes of older tokens** keep what they gave when they were released.
  An operation that reaches further names newer scopes in `besides`, of which the token needs one, such as `platform:manage`.
  They are for scripts: an assistant acts with every scope that its owner could give, and its rules decide.
- **Who acts.** An operation runs with the owner of the token as its actor (`server/auth/operation-actor.ts`).
  Server code that serves the console and the API asks `getActingUser` or `requireActingAdmin`.
  `requireAdmin` takes the browser session alone and guards what no token may do.
- **A new rule** needs its text in `settingsAssistants.json` and in the refusals of `assistant-rules.ts`.
  Put it in the level where a person would look for it, and never widen what an existing rule allows.
- **Files.** `transfers.ts` gives out addresses that work once (`transfer-tickets.ts`).
  They pass the edge without buffering, in a location of their own in `nginx.conf.template`.
- **Answers cost tokens** in every later turn, so they are short and say what they leave out.
  `render.ts` writes lines and tables, `read-answer.ts` picks the fields, the page and the newest lines of a log, and `run-answer.ts` tells a run.
  Use them in every tool: they are what keeps a name or a log line from looking like a part of the answer.
  - A new operation that reads declares `short` in its `assistant`: the fields of the object, or of one item of its list, that are needed to choose the next step.
    A dotted path reaches further in.
    Leave out ids that nothing takes, and what is rarely asked for: the answer names it.
    A test fails for a read without `short`, and for a field that its answer does not have.
  - A new area of actions, the first part of their names, needs a text in `action-areas.ts`.
  - Descriptions in the schema of a body are told to the assistant.
    Write one where a unit, `null` or a default is easy to get wrong, and none that repeats the name.
  - `machine-names.ts` finds the machine of a name and refuses one that is not unique, or that may not be because a host did not answer.
  - `budget.spec.ts` has the limits for the definitions of the tools and for common answers.
    Look for what an assistant does not need before you raise one.
  - A short answer has at most 7,200 characters and a full one 43,000, because clients refuse longer ones.

### Backup and restore

[Operations](docs/operations.md#backups) describes backups for operators.
The orchestrator's `backups` module owns the jobs, the archive and the restore.
`web` sends a snapshot of its own database, device icons and MFA key, and prepares its own database during a restore (`apps/web/src/server/persistence/restore/cli.ts`).
Neither app opens the other's database.

- **Backup.** One job runs at a time.
  It holds what brings Rebroid itself back, stops nothing and copies no data of a machine.
  Databases are copied online, never as files.
  The archive is a zip with a SHA-256 for each entry and `manifest.json` written last.
  With a passphrase, `BackupContentWriter` encrypts every entry and the manifest, and `manifest.json` is only a header with what the list shows.
  Entries are encrypted in chunks (`archive/entry-encryption.ts`), so that nothing is used before its tag was checked, and a changed, swapped or cut-off entry is refused.
  `MACHINE_DEFINITIONS` gives the definitions that hosts keep, within a time limit for each host.
  One that is away is named in the manifest and in the log of the job, and never fails the backup.
  Nothing reads these files back but `backups/files/:fileName/definitions`, which hands them out.
  The key of an encrypted backup is in `staging.json` until the restore is done, because the second half runs after the restart; the databases and keys lie decrypted beside it.
  Backups of v1.0.0 and earlier can also hold device volumes, named by application and profile, and could stop devices for the copy.
  The restore of those volumes, the start of devices after an interrupted backup and the columns of `backup_jobs` about them stay for that reason.
- **Checks before a restore.** The stager checks the manifest, compatibility and free space, extracts and verifies the files, and prepares copies of both databases: it migrates them, clears what belonged to the old host, such as sessions and external device connections, and marks active runs as failed.
  Nothing live changes yet.
- **Restore.** The console closes `INSTANCE_ADMISSION`, waits for admitted work, stops the machines in `RESTORE_MACHINES`, writes `restore-pending.json` and signals the supervisor, which runs `rebroid-app restore --pending` before it starts any role.
  The coordinator moves the current state to `pre-restore-<timestamp>` and puts the prepared state in place.
  Each change is written to `restore-journal.json` before it is made, so a failed or interrupted restore is undone in reverse order.

When you change something a backup holds:

- [Change the format](#change-the-backup-format) when an older release would read the new shape wrongly.
- Add a new state file to `archive/state-items.ts`.
  The names there are archive paths, so never rename one.
- Clear a new table that holds host-local or running state in `staged-preparer.ts` (web) or `orchestrator-staged-preparer.ts`.
- Name a database column that holds a value sealed with the keyring `sealed*`: `holdsSealedValues` (`database/workflow-keyring.ts`) finds it by that name, so that a missing keyring is never replaced while sealed values exist.
  Count sealed values kept elsewhere, like the keys of AI providers in the settings file, in `provisionFile`.
- Admit long work through `INSTANCE_ADMISSION`, or a restore can start in the middle of it.
- Call `assertRoom` of `HOST_DISK` before new work that fills the server's disk writes any state.
  Never call it for work that stops, removes, restores or frees something.
- Write a new restore step to the journal before it changes anything, and make its undo work when the step never happened.

#### Change the backup format

`formatVersion` in `manifest.json` says how to read a backup, and `CURRENT_FORMAT_VERSION` in `archive/manifest.ts` is the one that new backups get.
The comment there lists what each version is.
A backup also records the version of Rebroid and the migrations of its databases, which decide whether this release can restore it.

An optional field that every older release may ignore needs no new version.
For anything else:

1. Raise `CURRENT_FORMAT_VERSION`, describe the version in its comment, and add a schema and a reader to `manifestReaders`.
   Every reader returns the same `BackupManifest`, so the rest of a restore knows nothing of versions.
2. Leave the readers and schemas of released versions as they are, and make a new field optional or give it a neutral value in them.
3. Keep `format`, `formatVersion`, `rebroidVersion` and `createdAt` readable at the top of `manifest.json`, also in an encrypted backup.
   Older releases use them to say which version a newer backup needs.
4. Name the samples of the new version in `restore/backup-format-samples.spec.ts` and write them with `REBROID_WRITE_BACKUP_SAMPLES=1`.
   The samples in `test/fixtures/backups` are backups as each version wrote them, and the test restores every one up to the restart.
   Never write a released sample again: when it fails, the reader is wrong.

### Console design

UI work in `apps/web` follows [`apps/web/DESIGN.md`](apps/web/DESIGN.md) for tokens, components and visual rules, and [`apps/web/PRODUCT.md`](apps/web/PRODUCT.md) for who the console serves and the scenes it must work in.
Tokens live in `apps/web/src/app/globals.css` and shared primitives in `apps/web/src/components/ui`.
Update `DESIGN.md` when you change a token or a shared component's look.
Check UI changes in light, dark and OLED themes, with a non-default accent, in one of the named themes, and on a phone-width viewport.

### Translations

Messages are JSON files in `apps/web/src/i18n/messages/<locale>/<namespace>.json`.
English (`en`) is the typed source; Polish (`pl`) and Simplified Chinese (`zh`) must have the same keys, and `pnpm --filter rebroid-web i18n:check` (part of `lint`) fails when one is missing or extra.

- **New namespace.** Use one per feature area, in camelCase.
  Add the file in every locale and export it from every `index.ts`.
  Shared text goes in `common` and `errors`.
- **Keys** say what the text is for, not what it says: `settingsActivity.table.emptyTitle`.
  Error messages use the error code: `errors.<code>`.
- **Plurals** use ICU.
  Polish needs `one`, `few`, `many` and `other`: `{count, plural, one {# urządzenie} few {# urządzenia} many {# urządzeń} other {# urządzenia}}`.
  Chinese has only `other`.
- **Whole sentences only.** Don't join fragments; use `t.rich` for a link or emphasis inside a sentence.
- **Dates and numbers** use the named formats in `i18n/formats.ts` through `useFormatter` or `getFormatter`.
  CSV exports and file names stay the same in every language.
- **Not translated:** logs, messages from the orchestrator and text that users wrote.
- **Loading.** The browser gets the messages as one cached script per language (`i18n/client-messages.ts`), not inside each page.
  Server components read them from the files.
  A test that renders `ClientMessagesProvider` waits for that script.
- **Checking.** Tests render in English; use `renderWithLocale(ui, 'pl')` from `@/test/i18n` for Polish.
  In development, set the cookie `rebroid-locale=en-XA` to see stretched text, in which hard-coded copy stands out.

## Local development

You need Node.js 26 with pnpm through Corepack, which Node.js no longer bundles.
The display sidecar's WebRTC bridge needs Go, and running real Android containers needs a native Linux host with a rootful engine and binder support.
UI and API work runs on macOS too.

```bash
npm install --global corepack
corepack enable
pnpm install
```

Copy the environment templates without overwriting existing files:

```bash
cp -n apps/web/.env.example apps/web/.env.local
cp -n apps/orchestrator/.env.example apps/orchestrator/.env
cp -n apps/display-sidecar/.env.example apps/display-sidecar/.env
cp -n apps/firewall-agent/.env.example apps/firewall-agent/.env
cp -n apps/stream-relay/.env.example apps/stream-relay/.env
```

Then edit them:

- In `apps/web/.env.local`, set a random value for `MFA_ENCRYPTION_KEY` (at least 32 characters) and choose an `INITIAL_ADMIN_PASSWORD`.
- Use one random value for `ORCHESTRATOR_SHARED_SECRET` in the web and orchestrator files, one for `FIREWALL_AGENT_SHARED_SECRET` in the orchestrator and firewall agent files, and one for `STREAM_RELAY_SHARED_SECRET` in the orchestrator and stream relay files.
  Replace every `change-me`.
- Point the orchestrator at your engine with `DOCKER_SOCKET_PATH` or `DOCKER_HOST`.
  `dev.sh` also checks common socket locations.

`pnpm dev` starts web and the orchestrator, which cover most work.
It first builds the packages the orchestrator runs compiled; web compiles them from source.
`pnpm dev:all` also starts the display sidecar, for device viewers and the external broker.
The sidecar builds once and runs without a watcher, so restart it after changing it.
To run a service on its own, start it in its own terminal:

```bash
./apps/orchestrator/dev.sh
./apps/display-sidecar/dev.sh
./apps/web/dev.sh
```

| Service         | Local address                      |
| --------------- | ---------------------------------- |
| Web             | `https://127.0.0.1:3000`           |
| Orchestrator    | `http://localhost:4100`            |
| Display sidecar | `http://localhost:8000`            |
| Firewall agent  | `/tmp/rebroid-firewall/agent.sock` |
| Stream relay    | `/tmp/rebroid-stream/relay.sock`   |

The firewall agent, the stream relay, OCR and the external broker are optional, as in production.
Without `FIREWALL_AGENT_SOCKET` in `apps/orchestrator/.env`, the firewall feature is unavailable.
To work on network policy, start the agent on Linux with `./apps/firewall-agent/dev.sh` and uncomment `FIREWALL_AGENT_SOCKET` in `apps/orchestrator/.env`; the dev launcher keeps `FIREWALL_POLICY_BOOTSTRAP=false`.
The stream relay starts with `./apps/stream-relay/dev.sh`, and `STREAM_RELAY_SOCKET` in the same file connects it.
For OCR, see the [OCR sidecar guide](apps/ocr-sidecar/README.md); for streaming, the [display sidecar guide](apps/display-sidecar/README.md).

**Streams without the edge.** `next dev` proxies the WebSocket paths the edge hands to the orchestrator (`apps/web/src/lib/dev-edge-rewrites.cjs`), so the live stream, machine consoles and container terminals reach it.
Consoles and terminals have not been tried in a browser this way yet.
The orchestrator compares the `Origin` of a console or a container terminal with the host the browser opened.
The edge keeps that host in `Host`; Next's proxy puts it in `x-forwarded-host`, which the orchestrator reads only when `NODE_ENV` is `development`.
A console also needs a libvirt host the orchestrator reaches, which on macOS is a remote one over an agent or SSH, and Remote Desktop to machines of the local host needs the stream relay.
A terminal needs a running container.
Container screens need the test stack, because `next dev` does not serve `/w/`.
Add a path there when the edge gains one.
A path left unrouted never answers the upgrade, and Firefox, which connects one WebSocket per host at a time, then holds every other socket behind it, hot reload's included, so pages stop becoming interactive.

**Dev server memory.** `apps/web/dev.sh` caps the server's heap at 4 GB and starts it without Node source maps.
Set `DEV_MAX_OLD_SPACE_MB` to raise the cap, or `DEV_SOURCE_MAPS=true` for source-mapped server stack traces at the cost of several GB.

**LAN testing.** In `apps/web/.env.local`, set `DEV_HOST=0.0.0.0`, add your LAN IP to `NEXT_ALLOWED_DEV_ORIGINS`, and set `DEV_HTTPS_KEY` and `DEV_HTTPS_CERT` to a certificate that covers the LAN IP, `localhost` and `127.0.0.1`.

**External devices.** In `apps/orchestrator/.env`, set `EXTERNAL_ADB_BROKER_URL=http://127.0.0.1:8001`, `WEB_INTERNAL_URL=https://127.0.0.1:3000` and a new `EXTERNAL_ADB_BROKER_SECRET` of at least 32 characters; put the same secret in `apps/web/.env.local`.
`pnpm dev:all` then also starts a local broker; `pnpm dev:external-adb` starts only the broker.
Enable **External devices** in the console.
Wireless pairing needs Android SDK Platform Tools 37 or later on the host.

**Full stack.** To test the containers, run the test stack alongside your source tree.
It builds the images and uses separate volumes and ports (`https://localhost:3001`).
To test egress gateways with your own adapter, build it with `docker compose -f deploy/compose.yaml --profile egress-adapter build egress-adapter` first:

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml up -d --build
```

Do not run it on the same host as an active production stack: both manage the same host firewall rules, resource prefix and range of container workspaces.

### Database changes

Every schema change in either app needs its own new migration, including a change to a table added since the last release.
Never edit a committed migration or web migration step, including the initial schemas: development, test and release-candidate databases may already have applied it, and the runner does not apply an edited migration again.
Fix a committed migration with a new one that also works on databases that applied either version.
`pnpm migrations:check`, part of `pnpm check:static`, fails when an orchestrator migration from the latest release tag was edited or removed, or when the web schema changed since that tag without a new `webSchemaVersion`.

- **Orchestrator:** add a TypeORM migration class to `apps/orchestrator/src/database/migrations/`, named `<timestamp>-<slug>.ts` with a timestamp after the last one, and append it to `orchestratorMigrations` in `index.ts`.
  Give a column an explicit `type` unless its TypeScript type is `string`, `number` or `boolean` itself: a type from another file is unknown to a file compiled alone.
  Backups record the applied migration names, so a restore can check them.
- **Web:** add a step to the ordered runner in `apps/web/src/server/persistence/migrations/`.
  The runner tracks the schema version in the database's `user_version`.

Each release commits one database fixture per app, generated with that release's schema and representative rows, under `apps/orchestrator/test/fixtures/releases/<version>/` and `apps/web/test/fixtures/releases/<version>/`.
The oldest is v0.7.0.
The tests migrate every committed fixture to the current schema, so a change that breaks them would also break upgrading or restoring an older database.
Before you tag a release, add rows for any new tables to each app's generator, then run both generators and commit the databases:

```bash
pnpm --filter rebroid-orchestrator fixture:generate <version>
node apps/web/test/fixtures/releases/generate-web-fixture.ts <version>
```

If the schema still changes before the tag, delete the new release's two databases and generate them again.
Once a release is tagged, its fixtures are never regenerated.
Every value in them is a test value: the generators read no environment variables, and sealed values use a keyring of their own.
`.gitattributes` keeps `*.sqlite` binary.

To start again with empty local state, use `pnpm reset:orchestrator-state` or `pnpm reset:all-state` (dry run first, then add `-- --execute`).
See [Stored state](docs/operations.md#stored-state).

## Checks

While you work, check only what you changed:

```bash
pnpm vitest related --run apps/web/src/features/auth/components/login-card.tsx
pnpm vitest run apps/orchestrator/src/backups
pnpm vitest --project web
pnpm --filter rebroid-web exec oxlint src/features/auth/components/login-card.tsx
```

One Vitest run, set up in [`vitest.config.mts`](vitest.config.mts), has the tests of every workspace and needs no build; name folders or files to run a part of it.
`vitest related` runs the tests that import the files you name.
Lint is [oxlint](https://oxc.rs/docs/guide/usage/linter): the Node apps and packages extend [`oxlint.base.json`](oxlint.base.json) (the ESLint and typescript-eslint recommended rules) or [`oxlint.strict.json`](oxlint.strict.json), web has a complete config of its own, so a rule added to a shared file does not reach it, and [`lint/rebroid-plugin.mjs`](lint/rebroid-plugin.mjs) holds Rebroid's own rules.
Web, the display sidecar, the firewall agent, the host agent, the stream relay and `packages/agent-protocol` lint with type information.
Web's needs the route types that its type check generates, so Turbo runs that first; before a direct lint in a fresh checkout, run `pnpm --filter rebroid-web typecheck` once.
Prettier owns formatting, `pnpm typecheck` owns import resolution and knip owns unused dependencies, so lint does not repeat them.

Then run the tests of the owning workspace, and the full gate for shared or cross-app changes:

```bash
pnpm vitest run apps/web
pnpm test
pnpm check
```

`pnpm test` also runs the Go tests of the display sidecar's WebRTC bridge, which need Go.

`pnpm check` runs formatting, lint, type checks, tests, API contract drift, the libvirt-rpc package, dependency boundaries, package rules, dead code detection, released migrations, the layout of the Markdown files and production builds.
`pnpm check:static` runs everything except the tests and builds.

Test files share a worker and the modules it loaded, which is most of the suite's speed.
The setup files in [`test/`](test) and `apps/web/src/test/shared-worker-setup.ts` undo what a file leaves behind: mocks, spies, timers, environment variables, stubbed globals and the document.
A global that a file replaced comes back too, but one it added stays, so add it with `vi.stubGlobal`.
They also leave out the flush to the disk after a write, so no test can notice a missing `fsync`.
Module state stays as well: a test of a module that keeps some calls `vi.resetModules()` and imports it again.
Vitest checks no types, which `pnpm typecheck` does.
`pnpm test` skips coverage; `pnpm test:coverage`, which `pnpm check` and CI run, measures it against the thresholds in `vitest.config.mts`.
`next build` skips its own type check because `pnpm typecheck` runs first.

Turbo runs at most three tasks at once (`concurrency` in `turbo.json`): type checks, type-aware lint and the test suites each take a few GB.
CI runs the same steps as parallel jobs, and its `check` job passes only when all of them do.

`pnpm test:backend-services` runs the OCR tests, Compose wiring checks, the tests of the release scripts (`pnpm test:release`) and the supervisor, the page of a container screen (`pnpm test:stream-client`), the Google Play worker fixture, the egress adapter script and the volume archive helper check (`pnpm test:volume-archive-helper`, which runs the orchestrator's backup and restore helper commands against throwaway volumes); CI runs it as a separate job.
It needs the [OCR test dependencies](apps/ocr-sidecar/README.md#development) and a Compose version that supports `volume.subpath` and `!override`.
`CONTAINER_ENGINE` selects the engine binary for these and the reset scripts, and `OCR_TEST_PYTHON` the Python interpreter.

The web end-to-end suite runs Playwright against a production server on port 3001.
The skeleton contract route it tests is compiled only into builds made with `ENABLE_SKELETON_CONTRACT_ROUTE=1`, so build that way first, and do not reuse the build for a release:

```bash
ENABLE_SKELETON_CONTRACT_ROUTE=1 pnpm --filter rebroid-web build
pnpm --filter rebroid-web exec playwright install chromium   # once
pnpm --filter rebroid-web test:e2e
```

Playwright starts `next start` itself, or reuses a server already listening on port 3001 outside CI.

The [browser tests workflow](.github/workflows/browser-tests.yml) builds the web console that way once and runs the suite in three shards on GitHub.
It starts only by hand, for the branch you choose in the Actions tab or with `gh workflow run browser-tests.yml --ref <branch>`.
A shard with failures uploads the Playwright report with its traces.
The workflow is not part of Checks, so its result blocks neither a merge nor a release.
To make it required, move its jobs to `checks.yml` and add them to what `check` needs.

Changes to ADB or scrcpy startup and cleanup ordering need a [manual ReDroid run](apps/display-sidecar/README.md#protected-scrcpy-lifecycle).
Changes to the Google Play builder need `pnpm test:gapps-patcher` and a manual build of each affected Android version.
Changes to the pipes of consoles and container screens or to the agent link need the [stream load run](apps/orchestrator/README.md#stream-load).
Changes to egress routing need `pnpm test:egress-adapter`, the firewall agent tests and the [egress manual verification](apps/egress-adapter/README.md#manual-verification).
Changes to the networks or sysctls of `rebroid` or `display-sidecar` need `pnpm test:device-isolation` on a Linux host with a rootful engine: it checks that one device cannot reach another through a container on both networks.

### When to add a test

The suite holds the smallest set of tests that still notices a defect.
Add one when it fails for a defect that no other test, type, lint rule or schema notices:

- Test a module at the interface that others call, not its helpers: a helper's defects show there.
- One test for each decision that can go wrong is enough.
  Before you add a case, break the code it is about, each part of a combined condition on its own; when a test fails already, leave it out.
- What is only declared has no branch to break, so think of it on its own: permissions, a step's `losesData`, features of routes, limits of requests, and what an answer or a log must never hold.
  One test reads a whole table of them, such as `feature-flags/feature-guard-sweep.spec.ts`; add a new entry there.
- Leave out what a library or the framework does, the wording and markup of a component, and what a fake or a mock returns.
- These always have a test: who may do what and revocation, tokens, the firewall failing closed, the relay's refusals, the patterns for engine arguments, sealed credentials, limits, changes that can lose data, backup and restore, the order and replay of workflow runs, and migrations from old releases.
- A test waits for an event and never for a fixed time.
  For a time limit use fake timers, or `test/shorten-timers.ts` where real sockets are involved.
- When a change makes a test fail that says the same as another, delete one of them.

### Google Play builders

The [builder registry](apps/orchestrator/src/container-images/gapps/registry.ts) maps every supported Android version to exactly one builder.
Each builder declares its source and an ordered array of labelled operations.
The orchestrator sends a description of that array to the web app and saves it when a job is queued.
A job executes only the registered code.
Jobs created before workflow snapshots retain the original step list in the viewer.

1. Add a builder alongside [MindTheGapps](apps/orchestrator/src/container-images/gapps/mind-the-gapps.ts) or extend an existing builder's versions.
   Register it and update the supported Android versions in core if necessary.
   Keep step IDs unique and use lowercase letters and underscores.
   The runner owns `queued`, `complete`, cancellation and cleanup.
2. Compose [operations](apps/orchestrator/src/container-images/gapps/operations.ts) in the order the source needs.
   Mark the package acquisition step cacheable.
   Validate the package and base before patching, and finish with image validation.
   Use a new builder ID if a queued plan would become incompatible.
   Change the cache suffix whenever the same source revision could produce different bytes.
3. For a new worker recipe, update the Docker worker contract, allowlist its handler in `apps/gapps-patcher/run.sh`, copy any new source files in both Dockerfiles and bump the worker version in the Dockerfile, orchestrator and tests.
   Keep downloads inside the unprivileged worker.
   Never bundle APKs or patched images.
4. For Android-Generic updates, review the upstream revision, APK package names, SDK levels and native ABIs with `aapt2 dump badging`.
   Verify signing certificates with `apksigner verify --print-certs` against the previous trusted set.
   Review permission XML and init files.
   Update the [file hashes](apps/gapps-patcher/android16.py), then verify the assembled ZIP and record its SHA-256 and component versions in [the builder](apps/orchestrator/src/container-images/gapps/android-generic.ts).
5. Run the checks and manual builds above.
   On a fresh profile verify Play Store updates, Google sign-in, a Maps view, and persistence after a restart.
   Confirm cache hits show the correct step.
   A successful image build alone cannot verify Google account access.

### API contracts

The orchestrator describes requests and answers with zod schemas, one per request, answer or live event: one file per domain in `@rebroid/core/contracts`, and `@rebroid/core/virtual-machines` for virtual machines and libvirt hosts.
It validates a body with `@Body({ schema })` and a query with `@Query({ schema })`.
It has no OpenAPI document; what a route's name does not say, such as an error code that a caller has to know, is a comment on its handler.
It does not check its own answers; their type does.
Web parses its action input and the answers with the schemas, and `shared/contracts` names their types.
The orchestrator's dev server runs the compiled core, so after a change run `pnpm --filter @rebroid/core build` and restart it.
A body or query without a schema is not validated at all; `platform/request-validation.spec.ts` refuses one unless its handler is listed there as checking the body itself.

The display sidecar describes its own requests and answers in the same way, in the `*.schemas.ts` of each module.
`packages/display-sidecar-contracts` holds its OpenAPI document and the `src/schema.ts` generated from it, from which the orchestrator takes its types.
After changing its API, regenerate and commit both; its `openapi-document.spec.ts` builds the document from the code, without a running server:

```bash
pnpm openapi:generate --fetch
```

The sidecar's tests compare the document with the committed one, and `pnpm openapi:check` compares `schema.ts` with the document.
It has no validation pipe: a schema only documents the body unless the handler parses it, because an older orchestrator may still send what a newer schema would refuse.

- `@rebroid/core/contracts` has the helpers, the account ids, the fields and answers that several domains share (`fields`, `shared-answers`) and the settings that browser forms check with (`settings-forms`).
  A `request` refuses unknown fields, and so must every object in it.
  A `named` answer drops them and has no limits, because a machine made outside Rebroid may exceed them.
  Where a newer libvirt or agent may send a value nobody knows yet, `openEnum` names the known ones and lets a reader take any.
  A shape that goes both ways is one function that is called with `answerSide` and `requestSide`, which gives the request its own `...InputDto` id.
  Two schemas never share an id.
  The schema of a query is a `z.strictObject` without an id; the sidecar's document would not list the parameters of one behind a reference.
- Put limits on the fields.
  `.extend(schema.shape)` drops the rules of a whole object without an error, so those stay in the service or in web's action.
- Trim text before checking its length.
  A field takes `null` or may be left out only where its schema says so.
- The browser does not check live events.
  It ignores a kind it does not know, so a new kind is safe to add.
- Browser code imports the types with `import type`.
  The files it may load are `settings-forms`, `alert-values`, `backup-files`, `container-workspace-values`, `docker-values`, `machine-file-values`, `metric-values`, `remote-desktop-values` and `error-codes` in `contracts` and `limits` in `virtual-machines`.
  `pnpm boundaries` keeps the schemas and helpers out of it.
- The agent protocol keeps its own schemas, in `operations` of `packages/libvirt-adapter` and `packages/engine-adapter`.
  They limit what an untrusted agent may answer and leave refusals to the adapter, so do not replace them with these.

### Dependencies

Manage dependencies from the root workspace with the shared catalog in `pnpm-workspace.yaml` and the single lockfile; keep `catalog:` and `workspace:` references.
Deferred major upgrades are listed in [`.github/dependabot.yml`](.github/dependabot.yml):

| Area              | Coordination required                                                           |
| ----------------- | ------------------------------------------------------------------------------- |
| Node types        | Keep `@types/node` on 26.x until the runtime and images move together.          |
| TypeScript        | Upgrade the compiler and all consumers together.                                |
| NestJS            | Align runtime, testing and adapter packages and the root overrides.             |
| `@fastify/static` | Wait until NestJS's Fastify adapter and Swagger support the next major version. |
| `cron`            | Keep the major version that `@nestjs/schedule` pins.                            |
| Python            | Keep 3.13 until PaddlePaddle publishes wheels for a later version.              |

#### Base images

Each Dockerfile names its base images once, at the top, as `ARG <NAME>_IMAGE=<image>:<tag>`.
They have no digest, so a build takes the newest image of the tag: CI always, and your computer when it has no copy yet.
To refresh the local copies, run [`deploy/pull-base-images.sh`](deploy/pull-base-images.sh) or build with `docker compose build --pull`.
Layers that install system packages are reused while the base image is the same; `NO_CACHE=1 deploy/save-docker-images.sh` or `docker compose build --no-cache` installs them again.
Two builds of one commit can therefore differ, and the provenance of a published image records the digests it was built from.

To try another image, set the variable in the environment or in `deploy/.env`:

```bash
NODE_IMAGE=node:26-alpine3.24 docker compose -f deploy/compose.yaml build rebroid
```

| Variable            | Images                                           |
| ------------------- | ------------------------------------------------ |
| `NODE_IMAGE`        | `app` and `host-agent`, on Alpine                |
| `NODE_DEBIAN_IMAGE` | `display-sidecar`                                |
| `GO_IMAGE`          | `display-sidecar`, its WebRTC bridge             |
| `JDK_IMAGE`         | `display-sidecar`, its text input for Android    |
| `PYTHON_IMAGE`      | `ocr-sidecar`                                    |
| `ALPINE_IMAGE`      | `egress-adapter`                                 |
| `DEBIAN_IMAGE`      | `gapps-patcher`, only as a `docker build` option |

`compose.yaml` passes them on, and `pnpm test:compose` checks that it names them all.

#### Downloads

Archives that a Dockerfile downloads have a version and a SHA-256, each an `ARG` beside the `ADD`, and change only by hand or through a workflow.
The code depends on these versions, and the checksum notices when a published file is replaced.

- **FFmpeg and Selkies.** Run `node scripts/update-download.mjs ffmpeg` or `selkies`, with a version or for the newest one.
  It changes the Dockerfiles and `THIRD_PARTY_NOTICES.md`.
  Selkies must be the version of the [workspace images](#container-workspaces), so pin those in the same change.
- **Android SDK.** Change `ANDROID_PLATFORM_*` and `ANDROID_BUILD_TOOLS_*` in the [display sidecar's Dockerfile](apps/display-sidecar/Dockerfile) by hand.
- **scrcpy.** As below.

Dependabot does not track scrcpy.
The [scrcpy update workflow](.github/workflows/scrcpy-update.yml) looks for a new stable release every week, or on demand for a given version.
It builds the display sidecar with that release, runs [`scrcpy-smoke.mjs`](apps/display-sidecar/scripts/scrcpy-smoke.mjs) against ReDroid 13 and 16, and opens a `deps/scrcpy-v<version>` pull request only if both pass.
The pull request lists upstream protocol changes and still needs the [manual ReDroid verification](apps/display-sidecar/README.md#manual-verification) before merging.
Opening it requires **Allow GitHub Actions to create and approve pull requests** in the repository's Actions settings.
To update by hand, run `node apps/display-sidecar/scripts/scrcpy-release.mjs apply <version> <sha256>`.

Nor does it track these two, which have weekly workflows of their own:

- **libvirt.** The [libvirt update workflow](.github/workflows/libvirt-update.yml) tests a new stable release with `@rebroid/libvirt-rpc` and opens a pull request if it passes.
  See the [package's guide](packages/libvirt-rpc/README.md).
- **Images of apps and desktops.** The [workspace images workflow](.github/workflows/workspace-images.yml) compares the pinned images with their registry and changes nothing.
  See [Container workspaces](#container-workspaces) for pinning newer ones.

### Known vulnerabilities

[OSV-Scanner](https://google.github.io/osv-scanner/) compares the lockfiles (`pnpm-lock.yaml`, `go.mod` and the requirements files) and the packages in the images with the OSV database.
It runs in CI only and sends package names and versions to osv.dev.

| When                              | What it scans                                                      | Where the result is                   |
| --------------------------------- | ------------------------------------------------------------------ | ------------------------------------- |
| A pull request changes a lockfile | The pull request against its base; it reports what is new          | Summary of the `Vulnerabilities` run  |
| Checks on `main` and on a tag     | The lockfiles, and the `app` and `display-sidecar` images it built | Summary of the `release-images` job   |
| Every week, or by hand            | The lockfiles and the five published images                        | Summary of the run, and code scanning |

Nothing fails on a finding yet, because the first reports have not been triaged.
The policy once they are:

- A pull request fails on every vulnerability it brings in.
  One published later does not block unrelated work.
- A release fails on high and critical ones (a CVSS score of 7 or more, or a malicious package) that have a fixed version.
- An exception is an entry in [`osv-scanner.toml`](osv-scanner.toml) with a reason and an `effectiveUntil` at most 90 days away.
  Renewing it takes a new pull request.

To turn it on:

1. Triage what the weekly run lists: update, or add an exception.
2. In [`vulnerabilities.yml`](.github/workflows/vulnerabilities.yml) set `FAIL_ON` of the `compare` job to `any`.
   To also require the job, remove the `paths` filter first, or it never reports on other pull requests.
3. In the `release-images` job of [`checks.yml`](.github/workflows/checks.yml) set `FAIL_ON` to `${{ github.ref_type == 'tag' && 'fixable-high' || 'none' }}` and remove `continue-on-error` from the report step.
   The publish workflow waits for Checks, so nothing is published then.
   It does not cover the system packages of the other three images, which that job builds without loading.

Dependabot does not track the scanner.
To update it, change the version and the digest of its Linux binary in [`osv-scan`](.github/actions/osv-scan/action.yml).
No scan covers what the images download outside a lockfile: scrcpy, the Selkies client and the Android build tools.

## Releases

Versions follow [semantic versioning](https://semver.org/) over the surfaces [Compatibility](docs/compatibility.md) lists as stable: a release that breaks one of them is a new major version.
Pre-release tags such as `v1.1.0-rc.1` work too.

When you rename an environment variable, read the old name as a fallback for the rest of the major version, log one startup warning that names the new variable, keep both in `.env.example` comments and [Configuration](docs/configuration.md) until removal, and add an upgrade note.
Remove the old name only in the next major version.
Treat Compose service and volume names, workflow definition formats and the backup format the same way: [Compatibility](docs/compatibility.md#what-stays-stable) is the list operators rely on.

### Release checklist

Steps 2 to 5 go into the branch, so that nothing but the tag is left after the merge.

1. For a large release, or one that adds an image, first tag a pre-release such as `v1.1.0-rc.1` on the branch.
   That publishes its images without moving `latest`.
   Make the package of a new image [public](#publish-workflow), or nobody can pull it, and do step 9 with the pre-release.
2. Rename `## Unreleased` in [CHANGELOG.md](CHANGELOG.md) to `## v<version> - <date>` and add a new empty `## Unreleased` above it.
   Upgrade notes come first, after a short summary if the release is large: anything an operator must change, back up or check, renamed or retired variables, and the minimum version to upgrade from.
   A pre-release without its own section uses Unreleased.
   An **Agents** section says from which agent version the release works and what older ones cannot do.
   For a release that is not a pre-release, rename `next` in [`agent-support.json`](apps/orchestrator/src/host-agents/compatibility/agent-support.json) to the version, if it is there.
   The publish workflow fails without either.
3. Generate and commit the release's [database fixtures](#database-changes).
   Add rows for new tables to the generators first.
4. If the release raises the minimum version to upgrade from, update [Updates](docs/deployment.md#updates) and [Compatibility](docs/compatibility.md).
5. Put the new version in the examples that name a release: find them with `git grep -F v<previous version>` in `README.md`, `SECURITY.md`, `docs/`, `deploy/` and `.github/ISSUE_TEMPLATE/`, and leave sentences about what an older release did.
6. Merge to `main` and make sure Checks pass there, including the release image build, the stack test and the upgrade test.
   Start the [browser tests](#checks) by hand and look at their result.
   The quick start in `README.md` runs `latest`, so when it needs something new, it fails between the merge and the release: tag as soon as Checks have passed.
7. Tag the commit and push the tag.
   The date in the changelog should be this day.

   ```bash
   git tag -a v1.0.0 -m 'Rebroid v1.0.0'
   git push origin refs/tags/v1.0.0
   ```

8. Watch the [publish workflow](.github/workflows/publish-images.yml).
   Afterwards make the package of an image that was published for the first time public, and check that the GitHub Release has the right notes and that the images verify, as [SECURITY.md](SECURITY.md#verifying-release-images) shows.
9. Install the release on a test host from an existing installation of the previous release, and check that it upgrades and keeps its devices, workflows and backups.
   The [upgrade test](#upgrade-test) covers only an installation without them.

### Publish workflow

The publish workflow first fails when `CHANGELOG.md` has no notes for the tag (`scripts/release-metadata.mjs`).
It then builds the five `linux/amd64` images (`app`, `display-sidecar`, `ocr-sidecar`, `egress-adapter`, `host-agent`) with [Bake](deploy/docker-bake.hcl), each with an SBOM and full build provenance, pushes them to `ghcr.io/maeek/rebroid/`, signs them by digest with keyless cosign, and creates the GitHub Release from the tag's changelog section.

Besides the version tag, a stable release moves the floating tags it is newest in: `1.2` for its minor line, `1` for its major line and `latest` overall.
A backport such as v1.1.5 after v1.2.0 moves only `1.1`, and the GitHub Release is not marked latest.
Pre-releases move none.

Checks builds the same five images without pushing them on every pull request, push to `main` and release tag, starts the stack from them, runs the [upgrade test](#upgrade-test), and the publish job waits for it.
Both use the GitHub Actions layer cache through `REBROID_BUILD_CACHE`: pull requests only read it, other Checks runs save every stage's layers, and the publish job reuses the layers Checks built for the tag.
Checks also carries the web build's Turbopack cache across runs.

The Bake matrix is the one image list: `deploy/save-docker-images.sh` builds the same images with local tags, and `deploy/pull-base-images.sh` finds their Dockerfiles, through `deploy/image-builds.mjs`, which reads each build from Compose, so it works with Docker or Podman, and `pnpm test:compose` checks it against Compose.
After the first publish of an image, make its package public in its GitHub settings.

### Upgrade test

[`scripts/release-upgrade.mjs`](scripts/release-upgrade.mjs) upgrades a real installation from the last release.
It starts the published images of the newest stable release before the commit, or of the one before it when those cannot be pulled, with that release's `compose.yaml`, signs in with the generated password and changes settings.
Then it stops them and starts the images built from the checkout on the same volumes.
It passes when every service is healthy, `admin` can sign in, the old session still works and the settings are unchanged.
Migrations of a filled database are covered by the [release fixtures](#database-changes) instead.

Checks runs it in the `release-images` job, and a failure fails that job.
`pnpm test:release-upgrade --dry-run` prints the commands without running any.
To run it yourself, build the images with the `latest` tag first.
It uses the names and ports of a normal installation, so it refuses to run on an engine that holds anything of Rebroid.
It removes its own containers, networks and volumes afterwards.

## Pull requests and issues

Describe the problem and the resulting behaviour, and list the checks you ran.
The [pull request template](.github/pull_request_template.md) asks about what is easy to miss: security, deployment, databases, API contracts, the agent protocol, both languages, and what must be tried by hand.
Say which machines and hosts you tried a change on, because most tests use stand-ins for devices, guests, remote computers and other hosts.
Keep changes focused and never commit secrets, local state or private APKs.

Use GitHub issues for reproducible bugs and scoped feature requests.
Report vulnerabilities privately through the [security policy](SECURITY.md).
