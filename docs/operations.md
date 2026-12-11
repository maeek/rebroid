# Operations

Commands below use the base Compose file. Add any overlays you deployed with, such as `-f deploy/compose.release.yaml`.

## Health and logs

**Administration → System health → Service status** shows the state of every service. For the managed display service and the external device broker, **View logs** opens the container's recent output.

From the host:

```bash
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml logs --tail 200 orchestrator
```

Service names are `edge`, `web`, `orchestrator`, `display-sidecar`, `external-adb`, `ocr-sidecar` and `firewall-agent`. The only health endpoint exposed on the host is `https://<host>:3443/edge-health`. The OCR service becomes healthy only after its models have loaded, which can take a few minutes on first start.

## Troubleshooting

### Android does not start

- Check the device's **Diagnostics** tab for logs and **Startup timings**.
- If the container exits immediately, check binder support with the [ReDroid host checks](deployment.md#redroid-host-checks).
- If you enabled GPU rendering, switch back to **Software** under **Administration → Platform settings → Android defaults** and start the device again.
- If startup fails with "Could not block apps on the device from connecting to it", Android's `iptables` could not add a rule inside the device. On privileged devices, Rebroid adds that rule so apps cannot reach the device's root ADB service. Load the iptables filter modules on the host as described in [ReDroid host checks](deployment.md#redroid-host-checks), then start the device again.
- If **System health** reports reduced ADB protection for privileged devices, load `xt_owner` and `xt_addrtype` the same way and restart those devices.
- If Android boots but ADB times out, use **Restart display service** under **Administration → Device infrastructure → Managed display service** (this interrupts open viewers) and retry.
- If Start and Restart both fail, stop the device and choose **Runtime actions → Recreate runtime**.

### Viewer problems

Open **Streaming settings** in the viewer to see the transport, Android image and latest stream error.

- **Works locally but not remotely.** Check WebSocket support on your proxy and UDP reachability for WebRTC. See [Reverse proxy](deployment.md#reverse-proxy).
- **Frozen picture or repeated reconnects.** Switch transport between WebRTC and WebSocket in **Streaming settings**. Check `display-sidecar` (or `external-adb`) logs around the time of the failure.
- **`h264_profile_incompatible` on an external device.** The phone's encoder produced a format the browser cannot play over WebRTC. Use **WebSocket**.
- **No audio.** Make sure the app is playing sound and **Sound capture** is on. Android 11 and older external devices do not support audio capture.
- **Choppy video on the viewing machine.** Check that hardware video decoding is enabled in the browser.

### Container engine problems

Open **Administration → Device infrastructure → Docker overview → Infrastructure diagnostics** to see failed and slow requests. **Operation limits → Edit limits** adjusts concurrency and timeouts. On the host:

```bash
docker info
journalctl -u docker.service --since "15 minutes ago"
df -h /var/lib/docker
```

Slow or failing engine requests usually come from a full disk, an engine restart, memory pressure or heavy image builds on the same host.

### APK uploads fail

Check **Max APK size** in platform settings and the request body limit on any reverse proxy (at least 513 MiB for 512 MB APKs). The error shown in the console includes a request ID you can search for in the `web` and `orchestrator` logs.

### APK uploads are slow

The upload shows its speed while it runs. If it stays far below your upload bandwidth and the proxy is nginx or Nginx Proxy Manager with HTTP/2, raise `client_body_buffer_size` on the proxy. See [Reverse proxy](deployment.md#reverse-proxy).

## Backups

Rebroid's state lives in Docker volumes. To back up, stop the stack and copy these volumes (their names are prefixed with the Compose project name, `deploy_` by default):

| Volume                   | Contents                                                     |
| ------------------------ | ------------------------------------------------------------ |
| `web-data`               | Accounts, sessions, MFA key, device icons, TLS certificate.  |
| `orchestrator-data`      | Devices, workflows, run history, settings.                   |
| `orchestrator-keys`      | Keyring for workflow secrets and webhook URLs.               |
| `orchestrator-uploads`   | Uploaded APKs.                                               |
| `shared-secrets`         | Internal service secrets.                                    |
| `firewall-agent-secrets` | The firewall agent's copy of its service secret.             |
| `external-adb-keys`      | The broker's ADB identity, trusted by your external devices. |

Android profile data is stored in separate volumes created per device and profile, named `rebroid-data-<short ID>-<profile>`, where the short ID is the first 12 characters of the device ID. Renaming a device keeps its volumes. To list a device's volumes, filter by its full ID: `docker volume ls --filter label=com.rebroid.application-id=<device ID>`. Back up `web-data`, `orchestrator-data` and `orchestrator-keys` together; they reference each other.

## Stored state

While Rebroid is in pre-release, databases are created with the current schema on first start and are **not migrated** between versions. If a new version refuses to start with an unsupported schema error, back up and reset the affected state.

The reset scripts need Node.js on the host and use `docker`, or `podman` when Docker is missing; set `CONTAINER_ENGINE` to choose. They run as a dry run first; review the list, then repeat with `--execute`. They find Compose volumes by name and Rebroid-managed resources by label, so check the dry run carefully on a host with more than one deployment. If you run release images, set `RESET_HELPER_IMAGE` to your orchestrator image, for example `ghcr.io/maeek/rebroid/orchestrator:v0.1.0`.

### Orchestrator reset

Removes the orchestrator database, uploaded APKs and all Rebroid-managed containers, networks, profile volumes and images. Keeps accounts, secrets, settings and the broker's ADB keys. External devices must be enrolled again.

```bash
docker compose -f deploy/compose.yaml stop orchestrator
node scripts/reset-orchestrator-state.mjs
node scripts/reset-orchestrator-state.mjs --execute
docker compose -f deploy/compose.yaml up -d orchestrator
```

### Full reset

Also removes accounts, generated secrets and the broker's ADB keys. You get a new initial administrator password, and external devices must approve the new ADB key.

```bash
docker compose -f deploy/compose.yaml down
node scripts/reset-all-state.mjs
node scripts/reset-all-state.mjs --execute
docker compose -f deploy/compose.yaml up -d
```

## Workflow secret keys

Secret workflow inputs and webhook URLs are encrypted with a keyring stored in the `orchestrator-keys` volume at `/app/workflow-secrets/input-keys`. It is created automatically. If you lose it, encrypted values cannot be recovered, so back it up with the orchestrator database.

To rotate, add a new random 32-byte key (64 hex digits) at the start of the comma-separated keyring, keep the old keys, and restart the orchestrator. New values use the first key. Remove an old key only after every value encrypted with it has been replaced and backups that need it have expired.

## External ADB key rotation

**Broker ADB key** (trusted by your phones and VMs):

1. Turn off **External devices** under **Administration → Platform settings → Feature management**.
2. Back up and then delete the `external-adb-keys` volume, and recreate the broker with `docker compose -f deploy/compose.yaml up -d external-adb`.
3. On each device, revoke USB debugging authorizations and approve the new key.
4. Turn **External devices** back on and verify each device. Remembered devices verify automatically again once they accept the new key.

**Broker service secret:** stop `external-adb`, `orchestrator` and `web`, delete `external-adb/broker-secret` from the `shared-secrets` volume, then start them again. The orchestrator generates a new one.

## Google Play images

Under **Administration → Device infrastructure → Images → Google Play builder** you can build an Android 13, 14, 15 or 16 image with Google Play components. The builder patches the official ReDroid image with [MindTheGapps](https://github.com/MindTheGapps) in an unprivileged worker container. It needs at least 10 GB free disk and 3 GB of memory for Docker. Only one build runs at a time.

Built images stay on your host. Google sign-in, Play Protect certification and Play Integrity are not guaranteed.

If a device with a Google Play image shows a black home screen or fails to start after an update, rebuild the image with the same tag, stop the device and choose **Runtime actions → Recreate runtime**. Profiles are kept.

## AI providers

1. Enable **AI** under **Administration → Platform settings → Feature management**.
2. Open **AI providers** and add a provider: OpenAI with an API key, Ollama, or any OpenAI-compatible endpoint. The URL must be reachable from the orchestrator container.
3. Pick a model and assign it a role: **Device control** for the device agent, **Planning** for workflow drafts, and optionally **Screen understanding** for image interpretation.
4. Run the provider diagnostic. Device control needs a model with structured output or tool calling; screen understanding needs a vision model.
