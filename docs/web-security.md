# Web security

The web backend treats browsers and upstream proxy headers as untrusted. Vulnerabilities should
be reported through the [security policy](../SECURITY.md).

## Sessions and account access

- `getCurrentUser()` validates the persisted account session, auth epoch, per-user session version,
  disabled state, and required password changes. The protected routing shell and forced-password-change
  screen and completion use `getAuthenticatedUser()`.
- Account lookups by ID validate the account and its assigned groups in one SQLite snapshot.
  Directory-wide reads still validate every account and group. [Account lookup tests](../apps/web/src/server/auth/account-lookup.spec.ts)
- Each browser sign-in creates its own account session. Revocation takes effect on the next authenticated
  request, even if the browser retains the cookie. Visible protected tabs check every 15 seconds and
  when they regain focus. This status check leaves the existing 30-day rolling cookie lifetime alone.
- Session lists record browser and operating system labels, sign-in time, and last activity. The
  activity timestamp is updated at most every five minutes per session.
- The bootstrap admin replaces its initial password before normal access. Password replacement
  invalidates the old session and requires a fresh login. Sign-in and required password changes
  preserve the original console page and query. The [return-path validator](../apps/web/src/shared/model/auth-return-path.ts)
  limits destinations to local console routes.
- New password hashes use Argon2id. Existing bcrypt hashes upgrade after successful login.
- Administrators can change the minimum password length under **Users & groups → Users → Password policy**.
  The default is 8 characters. Set it to 0 to allow passwords from 1 to 128 characters.
  The policy applies when creating users, resetting passwords, and changing passwords.
- Login throttling persists in SQLite and applies to both account and source-address keys.
  Successful sign-in clears the account limit. The source budget lasts through its window.
- TOTP secrets use AES-256-GCM with `MFA_ENCRYPTION_KEY`; recovery codes are shown once and stored
  as hashes. A TOTP code can only complete one sign-in during its acceptance window. MFA changes
  invalidate sessions.

## Authorization

Accounts inherit permissions and quotas from explicitly assigned groups. Later groups take
precedence for permissions they define. The last assigned group supplies the complete quota
profile. Administrators membership grants platform administration,
all application and workflow permissions, and unlimited quotas. The built-in Users group
is assigned when a new account is created without an explicit group selection. Removing
the last membership leaves the account without group permissions. At least one enabled
account must remain in Administrators.

Check permissions and resource ownership on the server before orchestrator calls. Shared
permission/quota types support UI and server code, but browser visibility is not authorization.
The web backend validates application IDs and log sources before building upstream URLs and
encodes each path selector as its own segment. Administrative user and group page loaders check
current administrator access before reading account or group data. The [Users list loader](../apps/web/src/features/settings/users/pages/users-list/page-data.server.ts)
reads one directory snapshot and sends the browser only the [account fields and group options](../apps/web/src/shared/contracts/auth-user.ts)
used by the grid and the account creation dialog. The [Firewall inventory loader](../apps/web/src/features/platform/pages/firewall/page-data.server.ts)
projects each visible device to its policy, runtime status, and device and owner identifiers and names before sending it to the browser.
Automation definitions, targets, profiles, and triggers are revalidated before use; unknown command
permissions fail closed.

Cookie-authenticated mutation APIs require a same-origin `Origin`. NextAuth keeps its own CSRF
handling. Automation subscriptions use short-lived tokens. Open streams expire with their token
and reconnect through the web authorization check. Viewer access requires the current account
session and the matching display grant. Platform feature flags never replace permission checks.

## Proxies and public output

The edge accepts configured public hosts, strips internal-secret headers, and sets forwarded
host, HTTPS scheme, and client address. It uses the TCP peer address by default. Operators can
enable client-address forwarding for explicit proxy peers with `REBROID_TRUSTED_PROXIES`.
The public proxy must replace any client-supplied forwarding chain. Only the authenticated
workflow event WebSocket is routed under `/api/v1` through the edge. Internal API calls use the
private Compose network. See [reverse proxy deployment](deployment.md#reverse-proxies-and-media).

Public errors contain safe messages and request references. Ordinary users receive redacted
backend identifiers, endpoints, filesystem paths, and diagnostics. Raw upstream failures and
secrets must not appear in responses, logs, or client bundles.
Platform health and service diagnostics are available to platform administrators only.

The external broker runs separately from the managed display sidecar. It keeps its Android host
key in its own volume and uses a dedicated shared secret for internal API calls. USB and TCP
enrollment require the enrollment privilege, and viewing or automation requires the owner's
use privilege and a current verified attachment. The public edge exposes the external viewer
paths. Broker readiness responses exclude keys, paths, endpoints, and device serials.
Only platform administrators can read or change the external TCP allowlist. The broker accepts
policy revisions over its authenticated internal API and protects directly attached networks except a deployment-designated device interface.
The broker’s own addresses remain protected. Pairing and connection each check the destination against the policy. Android pairing establishes host trust. A fresh attachment also needs device verification, such as a code sent to the phone in a notification. CIDR entries permit all valid ports in the range and remain subject
to the broker's network restrictions. After synchronization, attachments retire when their
endpoints are no longer covered by any entry.

The `docker:open-terminal` privilege is derived from built-in Administrators membership.
Group policy cannot delegate it. The orchestrator validates the terminal WebSocket Origin
and asks the private web backend to check the live account session before upgrading. It
rechecks during the connection and closes the shell when authorization is lost. Terminal
sessions target the current running managed Android runtime by full container ID and
engine start time. ReDroid runs privileged by default, so terminal access can expose
host resources. The orchestrator logs session metadata and cleanup outcomes.

Audit details redact credential-like keys. Retention runs automatically from web settings,
and CSV exports neutralize spreadsheet formulas. Persistence changes use the
[documented reset procedures](operations.md#stored-state).

## Machine access

Personal API tokens authenticate requests to the versioned public API. The web service stores a SHA-256 digest of a random 256-bit bearer credential. Lookup checks expiry, account state, issuance privilege and operation scope, then the operation enforces its regular domain permissions and ownership checks. Token creation and personal revocation use a live browser session. Directory mutations verify administrator status again in the mutation queue. Audit records refer to the token ID. [Token authentication](../apps/web/src/server/auth/api-tokens.ts) · [Public route dispatcher](../apps/web/src/server/public-api/dispatch.ts)

Directory provisioning uses `users:write`. A token also needs `users:manage-admins` to grant or remove Administrators membership, reset an administrator’s password, or enable, disable or delete an administrator. A platform administrator can select both scopes when issuing a token in Account security. Existing tokens retain their original scopes. [Account mutations](../apps/web/src/server/auth/user-account-service.ts)

Each webhook URL carries a random 256-bit capability for one configured endpoint. Treat the full URL as a credential. The shipped proxies redact webhook paths and the edge forwards the capability separately from the internal request path. Apply equivalent settings to any additional reverse proxy, access logger or tracing service. Disable request-body and Authorization-header capture. Webhook delivery may use the sender's JSON only through each listener's configured mappings. Endpoint rotation, disabling and listener revision changes invalidate the corresponding queued grant at preparation. [Edge configuration](../deploy/edge/nginx.conf.template) · [Example reverse proxy](../deploy/examples/nginx-reverse-proxy.conf)

The orchestrator uses a digest for delivery lookup and stores an encrypted copy of each newly issued capability for the owner's **Copy link** action. Inventory and detail reads omit the capability. Copying requires workflow-management permission and records the endpoint ID in the audit log. Each delivery checks the endpoint's expiration and allowed methods before admission. [Webhook management](../apps/web/src/server/orchestrator/automations/webhook-actions.ts) · [Webhook persistence](../apps/orchestrator/src/automations/persistence/workflow-webhooks.repository.ts)

## Runtime authorization and revocation

Device viewers and public API clients submit workflow input values with the revision that defined their types. API clients read `inputRevision` from `GET /api/public/v1/workflows` and send it when starting the run. A new run with input values receives HTTP 409 if the revision is missing or stale. Review the current declarations before supplying values again. A retry of an already accepted idempotent request returns its original receipt. [Run admission](../apps/orchestrator/src/automations/services/automations.service.ts) · [Public workflow API](../apps/web/src/server/public-api/workflows.ts) · [Viewer input handling](../apps/web/src/shared/ui/automation/use-manual-run-inputs.ts)

The orchestrator reauthorizes every automation during target preparation through
`POST /api/internal/automations/authorize` on the web service. The orchestrator dev script
uses `https://127.0.0.1:3000` and Node's system certificate store to trust the Next.js development
certificate. Set `WEB_INTERNAL_URL` to match a custom local web listener. Compose uses `http://web:3101`.
The call uses the shared service secret, a bounded timeout, and fails closed when web is unavailable.
Public ingress strips this secret. The endpoint does not accept browser sessions as authorization.
The request specifies whether preparation intends to attach or start. The web service checks current
account state, command permissions, target ownership, and profile access. A Start request always
checks startup permission and quotas, including queued automation target reservations.
Scheduled runs therefore cannot retain permissions from the time their trigger was created.
AI steps that omit capabilities receive the permitted defaults from this fresh authorization.
Explicit capability lists are checked against the current account. Raw shell escalation requires
its own permission. Deploy web and orchestrator together when updating the authorization exchange.

Managed Create, Clone, Start and Recreate share the owner's transactional open-device limit with external attachment.
The web service sends the account's configured limit and translates the quota denial.

Administrative account and group commands recheck the actor when admitted to the mutation queue.
The web service validates the proposed change before revocation and commits pending revocation
with the access change. The display sidecar closes sessions for the affected owners through an
authenticated command. A failed pre-commit revocation blocks the account change. Pending
revocation survives a restart and retries in the background for each viewer provider. Managed
viewer grants resume after managed revocation succeeds, even while external revocation is pending.
Self-service password and MFA changes commit the same revocation job with the credential change.
Signing out a browser session revokes its
own access. Its viewer connections close at the next sidecar authorization check, which runs every
10 seconds. Viewers attached from other authorized browsers can stay connected.

The sidecar authenticates viewer attachments and HTTP controls through the private web
authorization route. Web checks the browser's current session, ownership, and the running container
ID or verified external attachment. Pending revocation blocks grants and attachments for the affected provider. Active transports
close on revocation or a failed authorization recheck. Attached transports with the same Display
session and browser credentials share a live recheck. Each new transport authorizes independently.
Viewer URLs contain the session ID and playback settings. nginx blocks the internal viewer authorization and display session management
routes from public ingress.

Workflow inputs must not override the session owner or supply alternate unchecked definitions.
Personal shortcuts accept workflow and target IDs and validated run settings. Reading, editing
and launching scope the saved record to the current account. The launch uses the revision shown
to the operator and an invocation key. The run reservation stores both so retrying the same
request can return the accepted run. A managed shortcut viewer rechecks the completed run and
its runtime before and after the viewer grant. External viewing uses the verified attachment
captured by the run. [Shortcut actions](../apps/web/src/server/shortcuts/actions.ts) ·
[Viewer grant checks](../apps/web/src/server/orchestrator/applications/viewer-grant-access.ts)

Manual workflow launches on external devices require the attachment shown in the viewer. The
web action checks the caller and attachment, and the orchestrator checks them again before queuing.
Requesting managed startup in a manual run requires Start applications. Operators with workflow run
access can use an already running device and its current profile. Drafting a workflow from an AI
conversation requires workflow management, workflow run, and AI run permissions.

Resource quotas apply to effective create defaults and reject unlimited update values under finite
quotas. The orchestrator authorizes the resolved image for create and clone, including the deployment
default and registry. The official Docker Hub `redroid/redroid` repository qualifies for Redroid-only
access. Third-party images require custom-image permission, and only administrators can provision
or clone them when privileged runtime mode is enabled. An app can use an APK owned by the app's
owner or published to the shared library. Only platform administrators can publish shared APKs.
The [upload route](../apps/web/src/app/api/apks/upload/route.ts) checks administrator access on
every file. The [APK catalog](../apps/orchestrator/src/apk/services/apk-catalog.service.ts) applies
block rules to publication, selection, and installation.

Unrestricted egress and allowlists covering at least 65,536 distinct IPv4 addresses outside
RFC 1918 private ranges require internet egress permission for manual and workflow updates.
The orchestrator checks the resulting policy before saving it. If reapplying a restricted policy
to a running app fails, the orchestrator stops that runtime.

The edge caps ordinary request bodies at 4 MiB, and the Next.js Proxy uses that same buffer limit.
Small JSON mutation routes check authentication before parsing and bound the bytes they read.
APK, image build context, and runtime file uploads check CSRF and authentication in their route
handlers and stream through per-route ingress limits. See [edge upload limits](../deploy/edge/nginx.conf.template).
Runtime file access is owner-only. File mutations require both Transfer files and Manage files.
Runtime file uploads have a 256 MiB per-file limit. Downloads use buffered responses and have a 25 MiB per-file limit.

Sign-in throttles the client address and each account-and-address pair. A request from another
client address has its own account attempt budget. Workflow drafting shares an [in-process limit](../apps/web/src/server/orchestrator/automations/workflow-draft.ts)
across the API and Server Action, with one active stream per account and a 15-minute usage budget.

Viewer control messages are validated at dispatch for allowed types, bounded text, finite coordinates,
and correctly typed modifiers. Public HTTP controls fix their action type on the server; clients cannot
change a keyboard/touch route into a clipboard operation. Control WebSocket payloads are bounded.
Development Swagger UI requires the declared `@fastify/static` dependency in both Nest services;
bootstrap regressions exercise UI assets and confirm internal routes still reject missing secrets.
