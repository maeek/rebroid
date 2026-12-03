# Architecture overview

Rebroid runs Android applications and automations on a single Linux host. The web UI handles
user access, the orchestrator manages applications, and dedicated services handle display
streaming, host firewall rules, and OCR. There is no distributed control plane or shared database.

## System layout

```mermaid
flowchart TB
  Browser["Browser"] -->|HTTPS| Edge["nginx edge"]
  subgraph Host["Linux host"]
    Edge -->|UI and BFF requests| Web["Next.js web"]
    Web -->|Authenticated API| Orchestrator["NestJS orchestrator"]
    Edge -->|Viewer and signaling| Display["Display sidecar"]
    Edge -->|Token-scoped run events| Orchestrator
    Edge -->|Authorized container terminal| Orchestrator
    Orchestrator -->|Container engine socket| Engine["Rootful Docker-compatible engine"]
    Engine --> Android["ReDroid containers"]
    Orchestrator -->|Session management| Display
    Display -->|Viewer authorization| Web
    Display -->|ADB and scrcpy| Android
    Edge -->|External viewer| Broker["External ADB broker"]
    Orchestrator -->|Registration and attachment operations| Broker
    Broker -->|Viewer authorization| Web
    Broker -->|Verified ADB transport| External["External phone or VM"]
    Orchestrator -->|Private Unix socket| Firewall["Firewall agent"]
    Firewall --> Rules["Host firewall rules"]
    Orchestrator -->|Image recognition| OCR["OCR sidecar"]
  end
  Display -.->|WebRTC media over UDP| Browser
  Broker -.->|WebRTC media over UDP| Browser
  Orchestrator -->|Optional model requests| AI["Local or remote AI provider"]
```

The [Compose deployment](../deploy/compose.yaml) publishes edge HTTPS on port `3443` by default.
The managed display sidecar and external ADB broker each publish a WebRTC UDP port. Other service ports are internal.
The firewall agent shares the host network namespace and exposes only a Unix socket.

## Service responsibilities

| Component                                           | Owns                                                                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Web** — Next.js                                   | Pages, authentication, users/groups, permissions, audit records, and the backend-for-frontend (BFF).                          |
| **Orchestrator** — NestJS                           | Stored application state, lifecycle jobs, APKs, Docker operations, workflows, schedules, settings, and feature configuration. |
| **Display sidecar** — NestJS and a Go WebRTC bridge | Viewer sessions, ADB, scrcpy sources, device controls, and media delivery.                                                    |
| **Firewall agent**                                  | Reconciliation of Rebroid-owned outbound firewall rules on the host.                                                          |
| **OCR sidecar** — FastAPI and PaddleOCR             | Image validation, preprocessing, model readiness, and bounded text recognition.                                               |
| **ReDroid containers**                              | Android execution and application data.                                                                                       |

## Application requests

1. The browser sends a same-origin request or Server Action to the web backend.
2. The web backend validates the session, permission, resource ownership, and input.
3. It calls the authenticated orchestrator API. Application services coordinate persistence
   and runtime operations through focused capability interfaces.
4. The web backend returns a public result with a request ID and a stable error code.

Normal application lists and details read stored state. Fresh Docker state is requested through
explicit reconciliation, rather than making every page read contact the engine.

Ordinary browser operations use the BFF. Automation event streams are a separate path: after web
authorization, the browser receives a short-lived subscription token and connects through the edge
straight to the orchestrator's event WebSocket. The container terminal also upgrades through the
edge. The orchestrator verifies the account session with web before opening the shell and rechecks
access during the connection. The edge strips internal shared-secret headers.

## Live display

The web backend checks ownership before a viewer session is created. The orchestrator prepares
the Android target, and the display sidecar owns the session. The sidecar asks web to verify the
signed-in owner and current runtime on connection and while the viewer is active.

Viewer assets, WebSocket media, and WebRTC signaling route from the edge to the sidecar.
WebRTC media travels directly between the sidecar and browser over UDP. Next.js does not relay media.

A session/profile source supervisor owns scrcpy. Each viewer transport attaches as an independent
consumer with a bounded queue. A disconnected browser or failed decoder detaches that consumer;
it does not tear down Android or ADB. See [display streaming](display-streaming.md) for the protocol
and recovery rules.

## Workflows and AI

The orchestrator stores workflow definitions, reserves a target before execution, runs steps,
and records ordered events. Conditional status updates prevent canceled or completed runs
from being overwritten by late work. Interrupted automation runs fail after restart.

AI tasks use a repeated observe, decide, validate, and act loop. Screenshots, Android UI evidence,
and optional OCR ground each decision. [AI automation](../apps/orchestrator/src/automations/ai/README.md)
describes provider selection and the authorization required for a one-run shell escalation.

The [orchestrator guide](orchestrator-architecture.md) covers lifecycle and automation coordination.

### External integrations

The web app owns the versioned business API, bearer credentials in web SQLite, and the in-app reference generated from its operation registry. Public requests run the same account and resource checks used by the console. The orchestrator owns webhook capabilities, listeners, input resolution, delivery history and run admission in its database. It commits webhook outcomes and eligible run reservations in one transaction, then dispatches runs. Preparation rechecks the grant and current execution privileges. Direct API run admission records an optional retry receipt in the same transaction as the first event. [Public operations](../apps/web/src/server/public-api/registry.ts) · [Webhook repository](../apps/orchestrator/src/automations/persistence/workflow-webhooks.repository.ts)

## State and recovery

| State                                                        | Owner and storage                                    |
| ------------------------------------------------------------ | ---------------------------------------------------- |
| Users, authentication, personal workflow shortcuts, preferences, and audit records | Web SQLite database and files in `web-data`. |
| Applications, lifecycle jobs, workflows, runs, and events    | Orchestrator SQLite database in `orchestrator-data`. |
| Runtime settings, provider configuration, and feature intent | Orchestrator settings file in `orchestrator-data`.   |
| Running application thumbnails                               | Private files in `orchestrator-data/runtime-snapshots`. |
| Uploaded APKs                                                | `orchestrator-uploads`.                              |
| Android application data                                     | Managed runtime volumes.                             |
| External ADB host keys                                       | Broker's private `external-adb-keys` volume.          |
| Internal service credentials and TLS material                | Deployment environment, shared secret volume and web data volume. |
| Viewer sessions and effective sidecar feature state          | Display-sidecar memory.                              |

Each process owns its database and files. SQLite is configured for local use; there is no multi-host
coordination layer. Application lifecycle recovery follows persisted job reservations. Automation
runs and interrupted image patch jobs fail instead of replaying partially completed work.

For existing state that is incompatible with a prerelease schema, follow the
[state reset procedures](operations.md#stored-state).

## Feature configuration

The orchestrator persists feature intent and revision, then publishes an immutable runtime snapshot.
Administrators manage feature flags under **Administration → Feature management**.
The switch shows the requested setting. The status shows whether the owning service has applied it.
The managed display receives the virtual-display and WebRTC flags. The external broker also
receives the external-devices flag. Each instance requires synchronized, enabled state for gated operations.

The [feature registry](../apps/orchestrator/src/feature-flags/feature-flag.registry.ts) defines
defaults, deployment prerequisites and what happens to active work when a feature is disabled.
For example, workflow runs drain, external attachments retire, and new viewers can use WebSocket
when WebRTC is off. Keep cancellation, revocation and cleanup available. Enabling a feature
preserves its operation-specific permission and admission checks.

Create app and the app's Network tab hide network access controls while the firewall feature is off. New apps
use unrestricted access, which requires the corresponding permission. The orchestrator API can
still save or reapply a disabled policy and start unrestricted apps. Restricted policy updates,
starts, and bulk reconciliation require firewall enforcement.
To remove existing host rules, enable the firewall feature and apply the app's disabled policy.

## Code boundaries

Runtime integrations stay in `apps/*`. Framework-neutral behavior shared by at least two apps,
and generated API contracts, live in [`packages/*`](../packages/README.md).

The web app separates feature UI, shared browser/server contracts, and server-only services.
The orchestrator separates domain use cases from Docker, database, filesystem, and process adapters.
Cross-domain calls use explicit facades or capability contracts; dependency checks enforce these boundaries.

Continue with the [web contributor guide](web-contributor-guide.md),
[orchestrator architecture](orchestrator-architecture.md), or [contribution guide](../CONTRIBUTING.md).
