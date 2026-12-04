# Operations

## Android GPU rendering

Use the [Linux GPU setup guide](deployment.md#android-gpu-rendering-on-linux)
to configure a render node on the Docker host. Saving records a platform setting.
The **Hardware Acceleration** section under **Administration → General** shows when recorded runtime
configuration differs from the saved setting and counts runtimes whose configuration is unknown.
Verify GPU activity using the renderer reported by Android.

If Start reports a device mapping problem, check that the configured render node
exists on the Docker daemon's host and that a deployment device mapping does not
use its container path for another device. If Android fails to boot with GPU
rendering, select **Software** under **Hardware Acceleration**, save, then use the
normal stopped application Start flow. This replaces the runtime when needed and
keeps persistent profile volumes.

Use **Overview** for app and workflow status and **System → Services** for service diagnostics.
For installation and host requirements, see [Deployment](deployment.md).

## Health checks

Compose publishes the edge's HTTPS port and the display sidecar's WebRTC media port.
Use the internal service network or a local development listener for internal HTTP checks.

| Service         | Endpoint                                                | Meaning                                              |
| --------------- | ------------------------------------------------------- | ---------------------------------------------------- |
| Edge            | `/edge-health`                                          | HTTPS ingress liveness.                              |
| Web             | `/login`                                                | Web container health check.                         |
| Orchestrator    | `/health/live`                                          | Process liveness.                                    |
| Orchestrator    | `/health/ready`                                         | Required Docker dependency readiness.                |
| Orchestrator    | `/api/v1/diagnostics` and `/api/v1/diagnostics/summary` | Authenticated full and shallow diagnostics.          |
| Orchestrator    | `/api/v1/metrics` and `/api/v1/metrics/docker`          | Authenticated metrics and Docker access diagnostics. |
| Display sidecar | `/health/live` and `/health/ready`                      | Process health.                                      |
| Firewall agent  | `/v1/health` on the private Unix socket                 | Committed firewall policy readiness.                 |
| OCR sidecar     | `/health/live` and `/health`                            | Liveness and model readiness.                        |

The orchestrator and display container health checks use liveness. The OCR container health check
uses model readiness and becomes healthy after warmup.
If a firewall update cannot be saved and rollback also fails, firewall health reports the
recovery failure. The next authenticated policy command first restores the committed rules.

## Docker troubleshooting

Open **Administration → Docker** and find **Infrastructure diagnostics** for failures, retries,
queue depth, and slow operations. Ordinary local engine requests
log slow work without terminating it; remote HTTP/TCP requests have bounded ordinary request timeouts.
Archive transfers, image pulls, builds, and exec streams have separate concurrency limits and deadlines.
For local connections, **Connection** shows the socket path as seen by the orchestrator.

Under **Operation limits**, **Edit limits** configures the orchestrator's Docker client. It offers
concurrent reads (1–64), concurrent long operations (1–16), slow-operation warnings
(100–300,000 ms), and long-operation timeouts (1,000–3,600,000 ms). Changes persist in orchestrator
settings and apply without a restart. Deployment values supply
the initial defaults. Updating concurrency retains running and queued work; running or already queued
long operations retain their deadlines. Mutations stay serialized. Runtime-default resets preserve
these separately managed Docker limits. Remote request timeouts and Docker connection settings remain
deployment-managed.

The system overview and Docker container details share recent stats samples by container ID for five seconds.
An overview refresh reports how many running containers contributed when a sweep reaches its deadline
or some stats reads fail. Stats reads have a bounded queue and a four-second deadline, including time
spent waiting to start. They yield to ordinary reads such as lifecycle
inspections. When the configured read limit is greater than one, at least one slot is reserved for ordinary reads.

Docker inventory views and the system overview share bounded summary snapshots for five seconds. The
overview can use a recent host-wide container list and otherwise asks Docker for managed containers
only. Docker writes through Rebroid invalidate snapshots, and direct Docker changes appear on the
next refresh after expiration. Details still inspect the selected object, and lifecycle operations
use fresh Docker reads.

On the Linux host, collect evidence around the failure time:

```bash
curl --unix-socket /var/run/docker.sock http://localhost/_ping
docker version
docker info
journalctl -xu docker.service --since "15 minutes ago"
df -h /var/lib/docker
df -i /var/lib/docker
```

| Evidence                               | Next check                                                 |
| -------------------------------------- | ---------------------------------------------------------- |
| Slow requests without a daemon restart | Image builds, transfers, cleanup, and competing host work. |
| Daemon restart or OOM                  | Docker service and kernel logs, host memory limits.        |
| Disk or inode exhaustion               | Engine storage capacity before retrying.                   |
| Failure after an engine update         | Engine version and API compatibility.                      |
| Android exits immediately              | [ReDroid host checks](deployment.md#redroid-host-checks).  |
| Viewer reconnects repeatedly           | [Display diagnostics](display-streaming.md#diagnostics).   |

### Slow display-network attachment

Boot observation and network attachment overlap. Correlate events by reservation and runtime
before comparing durations. [Startup ordering](orchestrator-architecture.md#android-startup-and-attachment-timing)

| Where the time goes | What to inspect |
| --- | --- |
| Android boot | In `android_boot_probe`, compare property readiness and runtime liveness for the same observation. Queue time precedes dispatch. `android_boot_observation_settled` marks the end of boot observation even if attachment is still draining. |
| Sidecar attachment | In `Android network attachment completed`, compare sidecar preparation, `dockerMutationQueueMs`, `networkConnectMs` and convergence time. A reused attachment issues no connect request. |
| ADB after boot | `display_sidecar_adb_preparation` records whether the transport was reused or reconnected, which preparation steps ran, and how long they took. |

For guest boot phase detail, enable `REDROID_COLLECT_BOOT_EVENTS=true` on the orchestrator
and inspect `android_boot_guest_events`. Collection is best effort and independent of readiness.

If the Docker request itself is slow, inspect the daemon log between the recorded dispatch and
settlement times (set `start_utc` and `end_utc` below). Look for gateway changes, port remapping, firewall lock waits and competing
network operations. Compare the sidecar’s network membership and published ports before and
after a controlled start. Limit inspect output to those fields because the full record can contain secrets.

```bash
journalctl --unit docker.service --utc --since "$start_utc" --until "$end_utc"
docker inspect --format '{{json .NetworkSettings.Networks}}' rebroid-display-sidecar
docker inspect --format '{{json .NetworkSettings.Ports}}' rebroid-display-sidecar
```

## Runtime image previews

Each orchestrator can prepare two runtime image previews at once, with up to sixteen waiting.
Concurrent requests for the same verified file version share archive and image work. The
orchestrator keeps up to 8 MiB of encoded previews for 30 seconds, and checks the file version
and current runtime before returning a preview. Filesystems that report coarse change timestamps
use fresh previews. Upload, rename, and delete invalidate previews for that runtime.

## Persistent profile downloads

Uploads to a stopped profile require the engine's volume mountpoint to be accessible inside
the orchestrator. The default Compose deployment exposes the engine socket and keeps profile
mountpoints on the engine host. Start the profile to transfer files through its running container.
When the mountpoint is accessible, the orchestrator creates the Android Downloads directory inside
it and publishes each file after the upload finishes. An offline upload and a saved-profile
deletion targeting the same volume return a conflict for the later operation. Retry it after
the first operation finishes. Transfers to other volumes can continue.

Ordinary Start uses the stored volume name for the active profile. Saved-profile selection and
offline Downloads derive the volume name from the resource prefix, application name, profile
name, and first eight characters of the application ID. A rename that changes the normalized
application name can therefore change the volume those operations select. Existing volumes
keep their original names and contents.

## Stored state

Web and orchestrator initialize fresh databases at startup. Prerelease schemas have no in-place upgrade path.
The webhook and API token release changes both initial schemas. Installations that predate this release must back up their state and follow the [full reset](#full-reset) before upgrading.
Shared APK publication adds a column to the [initial orchestrator schema](../apps/orchestrator/src/database/migrations/1800000009000-initialize-sqlite-schema.ts).
For an existing prerelease database without that column, see the [orchestrator reset](#orchestrator-reset).
For installations that already have webhooks, the orchestrator adds the last-triggered timestamp on startup using retained delivery receipts. When the old receipts have expired, the table shows **No recorded delivery** until the next accepted event.
Existing endpoints keep POST and have no expiration. A webhook originally stored with only a URL digest continues to work with its existing URL. To enable **Copy link** for that endpoint, explicitly rotate the URL once and update the sender.
Personal workflow shortcut settings live in the web database. The orchestrator stores their
accepted runs, invocation keys and events. Back up both databases together when preserving shortcuts and their history.
When resetting an existing installation, stop writes and take a restorable backup. Preview the
affected paths and engine resources with the operator before supplying `--execute`.
The web service stores device icons under `data/device-icons`. Set `WEB_DEVICE_ICONS_PATH` to
override the directory.
The Compose broker owns the separate `external-adb-keys` volume. To keep the configured
host identity when resetting or replacing the stack, retain that volume. Deleting it requires
authorizing the new broker key on Android again.

Verified external devices share the owner's open-device quota with managed Redroid devices. An
external connection reserves a slot while awaiting approval or verification. Disconnecting or
expiring the attempt releases the slot once the broker confirms detachment. The owner session limit
and deployment inactivity setting bound idle external attachments. Expiry detaches ADB and leaves
the phone or VM powered on.

These scripts discover base-stack volumes by name and managed resources by label on the current
Docker engine. Execution completes resource discovery and validates local removal paths before deleting state.
Review the dry run before executing on a host with other Rebroid deployments.
The test overlay uses different state volume names. To discard its Compose volumes, run
`docker compose -f deploy/compose.yaml -f deploy/compose.test.yaml down --volumes` with the same
project name used to start it. This deletes the test stack's accounts, databases, and generated
credentials. Managed Android containers, networks, and profile volumes are separate engine resources.

### Workflow secret keys

The Compose orchestrator stores the workflow encryption keyring in the `orchestrator-keys` volume at `/app/workflow-secrets/input-keys`. In development the orchestrator uses `apps/orchestrator/data/workflow-secrets/input-keys`. On first use the orchestrator generates a key if the database has no encrypted values. If an installation with encrypted values loses its keyring, restore the original keyring from backup. Both deployments support `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`. Back up the keyring securely alongside the orchestrator database and restore both to recover webhook URLs and saved workflow, schedule and webhook input secrets. For an independent orchestrator process, provide `WORKFLOW_INPUT_ENCRYPTION_KEYS` as a comma-separated list of 64-digit hexadecimal keys.

To rotate, prepend a new random 32-byte key to the keyring, retain the previous keys and restart the orchestrator. New secret writes use the first key. Keep old keys available until all affected secrets have been replaced and any backups that rely on them have expired. [Orchestrator entrypoint](../apps/orchestrator/docker-entrypoint.sh) · [Secret envelope implementation](../apps/orchestrator/src/automations/definition/secret-envelope.ts)

### Orchestrator reset

This removes the orchestrator database, uploads/build contexts, and Rebroid-managed runtime
containers, networks, volumes, and managed images. It preserves web data, shared secrets,
the orchestrator settings file, and external ADB keys. External device registrations stored in
the orchestrator database must be enrolled again.

```bash
docker compose -f deploy/compose.yaml stop orchestrator
pnpm reset:orchestrator-state
pnpm reset:orchestrator-state -- --execute
docker compose -f deploy/compose.yaml up -d orchestrator
```

For local development, stop the orchestrator process instead of the Compose service. The reset
supports local paths and Compose volumes; `DATABASE_PATH`, `UPLOADS_DIR`, and `RESET_HELPER_IMAGE`
can override discovery. The next startup creates the current schema.

### Full reset

Use this when web state also needs a clean schema. It removes local web/orchestrator state,
uploads, app profile data, device registrations, and Compose state volumes. This includes web
accounts, device icons and history, generated secrets, and the broker's ADB keys. The reset also
removes the default local development broker key directory. Environment files and bind-mounted
secrets are preserved.

```bash
docker compose -f deploy/compose.yaml down
pnpm reset:all-state
pnpm reset:all-state -- --execute
docker compose -f deploy/compose.yaml up -d
```

Stop local development processes as well. `docker compose down -v` removes the selected
project's Compose volumes, including web state and generated credentials. The full reset script
also handles local state and discovers labeled runtime resources outside Compose.

### Android device rollout and rollback

Deploy the web, orchestrator, display image, edge, and main Compose configuration from the same
revision. The broker and managed display service use the same image with separate configuration
and storage. Verify a fresh installation with the external feature off, then configure and enable
the broker and confirm the private readiness check and Casting status. Use the test Compose overlay
or a dedicated engine to keep the rehearsal away from an existing deployment's named resources.

Keep a restorable copy of the previous service images, Compose configuration, database volumes,
uploads, managed profile data, and secrets. Roll back the services and their matching state
together. Verify the backup can be restored before deleting the original volumes. Complete the
[native Linux streaming matrix](display-streaming.md#manual-verification) before declaring
physical USB, TCP VM, or managed Redroid viewing verified.

### External ADB key rotation

Turn off the External devices feature and let attachments retire. Stop and remove the broker container,
then back up its key volume using restricted access. Delete only the `external-adb-keys` volume
for the intended Compose project and recreate the service with the main file. Revoke the previous
debugging authorization on the phones or guests and approve the new broker key on each target.
Re-enable external devices and verify each attachment. To rotate the generated service credential,
stop the broker, orchestrator, and web, remove only `external-adb/broker-secret` from the project's
shared secrets volume, then start those services. The orchestrator generates a replacement.
Deployments with an explicit service-level credential override rotate it on all three services
and recreate them together. The default Compose stack reads the generated credential.
Forgetting an enrollment removes Rebroid's registration. Revoke Android's debugging authorization
on the device to remove host-key trust.

The orchestrator's Prometheus endpoint reports attachment operation durations and counts by
transport, operation, and outcome. It also counts stale viewer and automation requests and managed
viewer admissions. Compare managed admission results with the streaming matrix during rollout.
The metric labels omit serials, endpoints, accounts, and attachment IDs.

## Google Play image patching

Open **Docker → Images → Google Play builder** to build a local Android 13, 14, 15, or 16 image with
Google Play components. The builder patches the official ReDroid base with an x86-64 MindTheGapps
package built from a pinned GitLab revision. Android 15 uses `vic` and Android 16 uses `baklava`.

| Requirement   | Value                            |
| ------------- | -------------------------------- |
| Host          | Linux amd64, rootful Docker.     |
| Free storage  | At least 10 GB.                  |
| Docker memory | At least 3 GB; 4 GB recommended. |
| CPU           | 2 CPUs recommended.              |

Only one patch job runs at a time. The non-root worker has no Docker socket, host paths, or app
secrets. The pulled image digest, source revision, and package checksum are recorded; extraction
and APK/XML validation complete before the final image is accepted.

Patched images start ReDroid's `/init` directly with the base image's boot arguments and
`ro.setupwizard.mode=DISABLED`. To recover an app whose container logs report
`exec /usr/local/bin/rebroid-gapps-entrypoint: no such file or directory`, rebuild its Google Play
image using the same tag, then choose **Runtime actions → Recreate runtime** on the errored app.
Recreating the runtime keeps the app's profile volumes.

Android 15 and 16 images pair the upstream x86-64 Play Services APK with the
compatible, checksum-verified Google Services Framework from MindTheGapps' Android 13
source. If Home is black and ADB logcat reports `Failed to find provider com.google.android.gsf.gservices`,
rebuild the Google Play image with the same tag, stop the affected app, and choose
**Runtime actions → Recreate runtime**.

Canceling removes the worker and temporary files while retaining verified cache entries. A patch
job interrupted by restart is marked failed. A retry can reuse the cache. Under **Package cache**,
**Clear cache** removes verified packages for the selected Android version. The **Custom builder**
remains available for Dockerfile workflows.

APK dependency analysis is advisory: it can suggest a matching Google Play image without rejecting
an otherwise valid upload. Built images are local; Rebroid does not redistribute patched images
or guarantee Google login, Play Protect certification, or Play Integrity compatibility.

For builder changes, run `pnpm test:gapps-patcher` and manually build the affected Android versions.
Record image IDs, payload validation, duration, disk usage, and peak memory.

## APK library

Create app and App Configuration let users choose an available APK from their own uploads or
the shared library. In **Administration → APK library**, an administrator can drop several APKs
anywhere on the page or use **Upload APKs**. Each file is inspected and published separately.
Review or retry failures in the upload queue. Published APKs appear under **Saved APKs** for users
who can create an app or change its APK. [APK library page](../apps/web/src/features/applications/apks/pages/library/page-client.tsx)

When the operator selects a local APK within the [browser's lookup size limit](../apps/web/src/features/applications/apks/upload.ts),
the console can reuse an available, byte-identical APK already saved to their account. The browser
sends the SHA-256 hash for the lookup and streams the file if the lookup finds no usable match
within its deadline.
Published uploads remain available even when no app uses them. The **Clean orphaned APK files**
maintenance task removes abandoned transfers and unrecorded files after an hour.

In the APK library, a reviewer can search and filter distinct APK files and
inspect which apps reference them. Grant **Review APK library** to see the inventory, **Delete
APK files** to remove unused uploads, and **Manage APK blocks** to change platform-wide rules.
Reviewers can open an app's APK directly from the filename in its Overview.
Delete checks application references again before removing a file. Deleting a file preserves
matching block rules, which remain visible through the **Blocked** status filter.

**Exact file (SHA-256)** matches a single binary. **Android package name** matches every
version and signer of that package. Both scopes apply to uploads, reuse, and future managed
APK installations. Previously installed APKs stay on their devices. Unblock the applicable
scopes to make an APK available again.

## AI provider compatibility

Enable AI in **Administration → Feature management** before opening **Administration → AI**.
Assign enabled models to **Device control** for device tasks, **Planning** for workflow drafts and
suggestions, and **Screen understanding** if you want an optional vision model.

- In **AI → Add provider**, OpenAI starts with the editable `https://api.openai.com/v1`
  URL and GPT-5.6 Luna configured for planning and device control. Enter your API key and connect.
  If the project does not list Luna, turn off the starter model and choose another model after
  connecting. In the workflow editor, **Draft with AI** offers enabled models assigned to Planning.
- OpenAI workflow drafts use the Responses API with OpenAI's reasoning and sampling defaults.
  For GPT-5.6 Chat Completions requests that use function tools, Rebroid sends reasoning effort
  `none` for compatibility. The model's custom instructions still apply.
- OpenAI workflow drafts stream through Responses with storage disabled. If generated YAML needs
  repair, Rebroid sends the previous response items and validation feedback in the next request.
- When the official OpenAI API rejects a model request because of billing or quota, the provider's
  Connection tab and the providers grid show the observed error. The orchestrator caches the
  error in memory for that connection until a later model request succeeds or the orchestrator
  restarts. While either view is visible, the browser reads the cached result from Rebroid every
  10 seconds using the current admin session. These reads use no additional OpenAI requests or credentials.

- Choose Ollama for native chat or OpenAI-compatible server for llama.cpp, Lemonade, and other
  compatible servers. Use a URL reachable from the orchestrator. Transport and generation
  overrides are in the advanced settings.
- Keep server flavor separate from transport. Automatic detection checks Lemonade before Ollama compatibility endpoints.
- Use exact model IDs returned by the chosen transport. Do not append `:latest` to `/v1/models` IDs.
- Controller models need structured output or tool calling. Use the provider diagnostic to test a real
  controller response and vision request, rather than relying on an HTTP success status.
- OCR uses one deployment language through `OCR_LANGUAGE`; requests for another language are rejected.
- Raw shell access is disabled in device chat by default. A permission-checked approval creates one
  allowlisted follow-up and does not change future run or provider settings.

Model and perception tests use recorded fixtures, never live language or vision providers.
For display changes, follow the [manual verification matrix](display-streaming.md#manual-verification).
