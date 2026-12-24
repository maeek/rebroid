# Operations

Run `docker compose` commands from the `deploy` directory, where `.env` selects your Compose files. If you run releases, use `--no-build` instead of `--build`.

## Health and logs

**Administration → System → Health** shows the state of every service and the Rebroid version under **This host**. For the managed display service and the external device broker, **View logs** opens the container's recent output. **Stream relay** has a row while it is installed, and opens its log.

From the host:

```bash
docker compose ps
docker compose logs --tail 200 rebroid
```

Service names are `rebroid` (the orchestrator, web console and nginx), and the optional `display-sidecar`, `stream-relay`, `external-adb`, `ocr-sidecar` and `firewall-agent` (see [Components](deployment.md#components)). The only health endpoint exposed on the host is `https://<host>:3443/edge-health`. The OCR service becomes healthy only after its models have loaded, which can take a few minutes on first start.

### Log level

Rebroid logs at **Info** by default: errors, warnings, and events such as services starting, devices starting and stopping, and backups. Individual requests are not logged. To troubleshoot, open **Administration → System → Logs**, set **Debug** for the service you are looking at and read its entries on the same page; switch back afterwards, because debug logs grow quickly. The orchestrator, web console, display service and external devices broker each have their own level and apply a change within 30 seconds. Service logs are diagnostic output; what people did is in the **Audit log**.

`REBROID_LOG_LEVEL` in `deploy/.env` (`error`, `warn`, `info` or `debug`) sets the level services start with until a level is saved in the console. nginx, the OCR service and the stream relay follow only `REBROID_LOG_LEVEL`, after a restart: below `debug`, nginx logs only server errors.

## Troubleshooting

### Android does not start

- Check the device's **Diagnostics** tab for logs and **Startup timings**.
- If the container exits immediately, check binder support with the [ReDroid host checks](deployment.md#redroid-host-checks).
- If you enabled GPU rendering, switch back to **Software** under **Administration → Android → Defaults** and start the device again.
- If startup fails with "Could not block apps on the device from connecting to it", Android's `iptables` could not add a rule inside the device. On privileged devices, Rebroid adds that rule so apps cannot reach the device's root ADB service. Load the iptables filter modules on the host as described in [ReDroid host checks](deployment.md#redroid-host-checks), then start the device again.
- If **Health** reports reduced ADB protection for privileged devices, load `xt_owner` and `xt_addrtype` the same way and restart those devices.
- If Android boots but ADB times out, use **Restart display service** under **Administration → Android → Display** (this interrupts open viewers) and retry.
- If Start and Restart both fail, stop the device and choose **Runtime actions → Recreate runtime**.

### Viewer problems

Open **Streaming settings** in the viewer to see the transport, Android image and latest stream error.

- **Works locally but not remotely.** Check WebSocket support on your proxy and UDP reachability for WebRTC. See [Reverse proxy](deployment.md#reverse-proxy).
- **Frozen picture or repeated reconnects.** Switch transport between WebRTC and WebSocket in **Streaming settings**. Check `display-sidecar` (or `external-adb`) logs around the time of the failure.
- **WebSocket is active although WebRTC is selected.** Either WebRTC delivered no video, or the device's encoder produces a format the browser cannot play over WebRTC. **Streaming settings** shows which. After failed connections the viewer tries WebRTC again after 30 minutes, or when you select it again.
- **No audio.** Make sure the app is playing sound and **Sound capture** is on. Android 11 and older external devices do not support audio capture.
- **Choppy video on the viewing machine.** Check that hardware video decoding is enabled in the browser.

### Container engine problems

Open **Administration → Docker → Infrastructure diagnostics** to see failed and slow requests. **Operation limits → Edit limits** adjusts concurrency and timeouts. On the host:

```bash
docker info
journalctl -u docker.service --since "15 minutes ago"
df -h /var/lib/docker
```

Slow or failing engine requests usually come from a full disk, an engine restart, memory pressure or heavy image builds on the same host.

### A container does not start

Its page shows the reason:

- **Firewall needed**: Rebroid starts [containers](deployment.md#containers) only while the firewall service is available. Check that `firewall-agent` runs, and look at **Firewall enforcement** under **Administration → System → Features**. `CONTAINER_WORKSPACE_ALLOW_LAN=true` starts containers without it, and lets them reach your LAN.
- **Limit reached**: the account is at a limit for running containers, their CPUs and memory, or at its limit for open machines. Stop another container or machine, or change the [limits](configuration.md#containers).
- **The server does not have enough free memory to start this container**: stop something else on the host, or create the container again with less memory.
- **The container engine does not answer**: see [Container engine problems](#container-engine-problems).
- **No free network address range is left for this container**: other networks use the addresses. Set `CONTAINER_WORKSPACE_SUBNETS` to a range that is free in your network.

### The screen of a container stays empty

- **This browser could not open the address of the screen**: the browser does not reach the [second address](deployment.md#the-second-address), or asks about its certificate. Choose **Open the address**, accept the certificate and go back. If the page does not open at all, check the firewall and the reverse proxy for port `3444` or for the name in `REBROID_STREAM_HOST`.
- **Container screens need HTTPS and a stream address, and this address has none**: open Rebroid over HTTPS.
- **The stream relay is not installed** or **The stream relay is not available**: look at the **Stream relay** row on the **Health** page and at `docker compose logs stream-relay`.

### Remote Desktop does not connect

- **There is no choice between Console and Remote Desktop.** It is there while the virtual machine runs, for accounts that may control its console and use its clipboard. On the host Rebroid runs on, it needs the `stream-relay` service.
- **The address of the guest is not known.** The host found no IP address. An administrator can choose **Enter address**.
- **Remote Desktop of the guest could not be reached.** Check that Remote Desktop is on in the guest, that the guest's firewall allows port 3389, and that the libvirt host reaches the guest's address. An agent of an earlier version must be [recreated](#add-docker-or-remote-desktop-to-a-host) first.
- **The certificate of the guest changed.** This is normal after Windows was installed again or renewed its certificate. Compare the two fingerprints before you choose **Trust and connect**.

### No internet through an egress gateway

Check the gateway's state under **Administration → Networking → Egress gateways**, then see [Troubleshooting](egress-gateways.md#troubleshooting) in the egress gateways guide.

### APK uploads fail

Check **Max APK size** in platform settings and the request body limit on any reverse proxy (at least 513 MiB for 512 MB APKs). The error shown in the console includes a request ID you can search for in the `rebroid` logs.

### APK uploads are slow

The upload shows its speed while it runs. If it stays far below your upload bandwidth and the proxy is nginx or Nginx Proxy Manager with HTTP/2, raise `client_body_buffer_size` on the proxy. See [Reverse proxy](deployment.md#reverse-proxy).

## Backups

Administrators back up and restore Rebroid under **Administration → System → Backups**. A backup is one zip file with accounts, devices, workflows, run history, settings and the keys for workflow secrets and MFA. Device data, uploaded APKs and the external ADB key are optional. The home folders of [containers](user-guide.md#containers) are never included: copy their volumes yourself, which `docker volume ls --filter label=com.rebroid.kind=container-workspace` lists.

Backups are kept in the `backups` volume, at `/app/backups` in the `rebroid` container. To keep them on another disk, mount a host directory there instead, for example in `deploy/compose.override.yaml`:

```yaml
services:
  rebroid:
    volumes:
      - /srv/rebroid-backups:/app/backups
```

**Keep backup files private.** A passphrase protects only the keys inside. Everything else, including accounts, workflows and device data, can be read by anyone who has the file. Without a passphrase, the keys can be read too.

### Create a backup

1. Open **Administration → System → Backups** and choose **Create backup**.
2. Choose what to include:
   - **Device data** copies each device's Android data. Without it, restored devices start empty. **Skip user files** leaves out Downloads, photos, videos and music, and keeps app data.
   - **Running devices**: skip them, or stop them for the copy and start them again afterwards. Devices can't start while their data is being copied. A device whose owner has reached their open-device limit in the meantime stays stopped; the finished backup lists it.
   - **Uploaded APKs** keeps the APK library and reinstalls working.
   - **External ADB key** means phones you already approved won't ask again after a restore.
3. Optionally enter a passphrase of at least 12 characters to protect the keys. If you set one, you need it to restore, and it cannot be recovered. Without one, the backup list marks the backup **No passphrase**, and restoring it asks for none.

The page shows progress until the backup finishes. Then download it, or copy it from the host:

```bash
docker compose cp rebroid:/app/backups/rebroid-backup-20261213T101500Z.zip .
```

### Restore a backup

A restore replaces all of Rebroid's state with the backup, and signs everyone out. A newer release can restore a backup from an older one, but not the other way round. Nothing changes until the file, and its passphrase if it has one, have been checked.

After a restore:

- Every device is stopped. Devices whose Android image is not on this host, such as a Google Play image built on the old host, must have the image built again before they start. Phones and VMs must be connected and verified again.
- Devices keep their egress gateway. Rebroid looks for each gateway's VPN container by name on this host. Until a container with that name runs, the gateway shows **Container stopped** and its devices have no internet. Start the VPN container under the same name, or set the devices to **Direct**. A route that an interrupted automation changed goes back to what it was before the run.
- Containers come back, but the files in their home folders do not, unless their volumes are still on this host.
- API tokens revoked after the backup was made work again. Revoke them again.
- Virtual machine hosts come back as they were at the time of the backup. Hosts whose agent was enrolled before it reconnect by themselves, as long as the address they use leads to this instance. A host that got a new agent since needs a [new command](#replace-an-agent), a host added since must be added again, and a host removed since is let in again until you remove it.
- If the backup included the external ADB key and you restored from the console or the setup screen, restart the broker so it uses the restored key: `docker compose restart external-adb`.
- The replaced state is kept in a `pre-restore-<time>` folder in the backups volume, and replaced device data in volumes labelled `com.rebroid.component=pre-restore`. Delete them once you no longer need them.

The restore refuses to run when `deploy/.env` sets `MFA_ENCRYPTION_KEY`, because the backup brings its own key. Remove it first.

The backup also brings its keyring, which replaces the one Rebroid created. If you use [your own keyring file](configuration.md#keyring), the restore leaves it as it is, and refuses to run unless it holds every key of the backup's keyring. Add the missing keys to your file, or remove `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE` from `deploy/.env` to use the keyring of the backup.

**From the console.** Under **Administration → System → Backups**, choose **Restore** on a backup, or **Upload** a backup from another host first. Rebroid checks the backup while it keeps running and shows what will change. When you confirm, it waits for running workflows, image builds and image pulls on this host to finish, stops every device, restarts and applies the restore. If that work is still running after five minutes, the restore stops, names it, and nothing changes: cancel it or let it finish, then restore again. **Keep current device data** keeps a copy of the devices' current data, so a failed restore can put it back; turn it off only when there isn't enough space. A console restore needs the default `rebroid` service. If you run the orchestrator and web console as separate containers, use the command line.

**On a new host.** Install Rebroid, sign in with the initial administrator password and choose **Restore from backup**. It's offered only while the new instance is still empty.

**From the command line.** Use this when the console is unavailable. Stop the stack and every device, then run the restore with the backup's name in the backups volume:

```bash
docker compose stop
docker ps -q --filter label=com.rebroid.component=runtime | xargs -r docker stop
docker compose run --rm --no-deps rebroid restore --file rebroid-backup-20261213T101500Z.zip
docker compose up -d
```

It asks for the passphrase if the backup has one; `--passphrase-file <file>` reads it from a file instead. Backups made by this release without a passphrase can't be restored by older releases. To restore a file from elsewhere on the host, mount it and pass its path, such as `-v "$PWD/backup.zip:/tmp/backup.zip:ro"` before `rebroid` and `--file /tmp/backup.zip`. Add `--discard-current-device-data` if there isn't space to keep a copy of the current device data. It refuses while devices are running; `--force` skips that check. If a restore was interrupted, for example by a host crash, the next start or `restore` run rolls it back first; run the restore again afterwards. The command exits with `0` when the restore succeeded, `1` when it failed and was rolled back, and `2` when it refused to start and changed nothing.

### Manual copy

Without the backup feature, stop the stack and every device, and copy these volumes. Their names are prefixed with the Compose project name, `deploy_` by default:

| Volume                   | Contents                                                     |
| ------------------------ | ------------------------------------------------------------ |
| `web-data`               | Accounts, sessions, MFA key, device icons, TLS certificate.  |
| `orchestrator-data`      | Devices, workflows, run history, settings.                   |
| `orchestrator-keys`      | [Keyring](#keyring) for the secrets in `orchestrator-data`.  |
| `orchestrator-uploads`   | Uploaded APKs.                                               |
| `shared-secrets`         | Internal service secrets.                                    |
| `firewall-agent-secrets` | The firewall agent's copy of its service secret.             |
| `stream-relay-secrets`   | The stream relay's copy of its service secret.               |
| `external-adb-keys`      | The broker's ADB identity, trusted by your external devices. |

Android profile data is stored in separate volumes created per device and profile, named `rebroid-data-<short ID>-<profile>`, where the short ID is the first 12 characters of the device ID. Renaming a device keeps its volumes. To list a device's volumes, filter by its full ID: `docker volume ls --filter label=com.rebroid.application-id=<device ID>`. Copy `web-data`, `orchestrator-data` and `orchestrator-keys` together; they reference each other.

## Docker volume sizes

**Administration → Docker → Volumes** shows each volume's size from its last measurement. Measuring reads every file in a volume, so Rebroid measures only when you ask: choose **Measure sizes** for the volumes the search and filters show, select volumes and choose **Measure selected**, or open a volume and choose **Measure**. Choose **Stop** on the progress notice to stop a measurement; volumes measured so far keep their new sizes. To keep sizes current, add a task with the **Measure Docker volume sizes** job under **Maintenance tasks** and schedule it for a quiet time. Backup size estimates use the same sizes. Volumes of other hosts are not measured.

A volume that can't be measured shows **Couldn't measure** and the reason on its page, for example a volume backed by a host folder that no longer exists. The other volumes are still measured.

To free space, select volumes and choose **Remove selected**, or open one and choose **Remove**. Rebroid removes only volumes no container mounts, and keeps volumes that hold data of an existing device: delete those with the device or its profile. Volumes of removed devices show **Removed device**; **Show only these** lists them. Removing a volume deletes its data, so take a backup first if you might need it.

## Stored state

Rebroid migrates its databases when it starts after an update. Going back to an older release is not supported. To undo an update, check out the older release and restore a backup made before the update.

To start over instead, use the reset scripts. They need Node.js on the host and use `docker`, or `podman` when Docker is missing; set `CONTAINER_ENGINE` to choose. They run as a dry run first; review the list, then repeat with `--execute`. They find Compose volumes by name and Rebroid-managed resources by label, so check the dry run carefully on a host with more than one deployment. They use the `app` image Compose runs; set `RESET_HELPER_IMAGE` to use another image.

### Orchestrator reset

Removes the orchestrator database, uploaded APKs and all Rebroid-managed containers, networks, volumes and images, including device profiles and the home folders of containers. Keeps accounts, secrets, settings and the broker's ADB keys. External devices must be enrolled again.

```bash
docker compose stop rebroid
node ../scripts/reset-orchestrator-state.mjs
node ../scripts/reset-orchestrator-state.mjs --execute
docker compose up -d rebroid
```

### Full reset

Also removes accounts, generated secrets and the broker's ADB keys. You get a new initial administrator password, and external devices must approve the new ADB key.

```bash
docker compose down
node ../scripts/reset-all-state.mjs
node ../scripts/reset-all-state.mjs --execute
docker compose up -d
```

## Turn off Android, Containers or Docker

Turning off **Android**, **Containers** or **Docker** under **Administration → System → Features** first shows what it stops. Turning off Docker turns off Android and Containers too.

While Android turns off, its row reads **Turning off…**. Rebroid lets each device's running work finish, ends its viewers, stops it and removes its container and its own network with that network's firewall and egress rules. It detaches connected phones and VMs. Device profiles, records and external device enrollments stay, so turning Android back on brings the devices back stopped. If a step fails, the row reads **Sync failed**: fix the cause, for example a stopped container engine, and choose **Retry**. Turning Android back on cancels a teardown that is still running. A teardown cut short by a restart resumes when the orchestrator starts.

While Containers turns off, Rebroid stops every container people made under **Machines** and removes it with its network. The home folders stay, so turning it back on brings the containers back stopped. Turning off **Firewall enforcement** also stops running containers, unless they may reach your LAN.

With Docker off, Docker pages, the Docker of other hosts, container image pulls, image builds and Docker operation limits are unavailable. Maintenance tasks that clean up Docker or measure volumes are hidden and do not run; they return with Docker. With Android off, device pages, the device viewer, Android defaults and workflows that target devices are unavailable. Schedules on devices are skipped and say that Android was turned off.

## Keyring

Secret workflow inputs, webhook URLs, the keys for virtual machine hosts and the API keys of AI providers are encrypted with a keyring stored in the `orchestrator-keys` volume at `/app/workflow-secrets/input-keys`. It is created automatically. To use a file of your own, see [Keyring](configuration.md#keyring) in the configuration guide. If you lose the keyring, encrypted values cannot be recovered, so back it up with the orchestrator database.

Without its keyring, Rebroid starts but cannot use what is encrypted. AI providers with an API key are unavailable too. It does not create a new keyring while encrypted values exist.

To rotate, add a new random 32-byte key (64 hex digits) at the start of the comma-separated keyring, keep the old keys, and restart the orchestrator. New values use the first key. Remove an old key only after every value encrypted with it has been replaced and backups that need it have expired. To encrypt the API key of an AI provider with the new key, enter it again.

## External ADB key rotation

**Broker ADB key** (trusted by your phones and VMs):

1. Turn off **External devices** under **Administration → System → Features**.
2. Back up and then delete the `external-adb-keys` volume, and recreate the broker with `docker compose up -d external-adb`.
3. On each device, revoke USB debugging authorizations and approve the new key.
4. Turn **External devices** back on and verify each device. Remembered devices verify automatically again once they accept the new key.

**Broker service secret:** stop `external-adb` and `rebroid`, delete `external-adb/broker-secret` from the `shared-secrets` volume, then start them again. The orchestrator generates a new one.

## Virtual machine hosts

These sections are about hosts connected through an [agent](deployment.md#add-a-host-with-an-agent). Run the commands on the libvirt host.

### Update an agent

A host's page shows the version of its agent. Update Rebroid first. It works with agents up to two minor versions older, so the hosts can follow one by one. Then run this with the tag of your release:

```bash
IMAGE=ghcr.io/maeek/rebroid/host-agent:v1.0.0
docker pull $IMAGE
docker stop -t 30 rebroid-host-agent && docker rm rebroid-host-agent
docker run -d --name rebroid-host-agent --restart unless-stopped \
  --network host \
  -v rebroid-host-agent:/var/lib/rebroid-agent \
  -v /var/run/libvirt:/var/run/libvirt \
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \
  $IMAGE
```

If the agent also serves Docker, add this line before `$IMAGE`:

```bash
  -v /var/run/docker.sock:/var/run/docker.sock \
```

With Compose, set the tag in `compose.yaml` and run `docker compose pull && docker compose up -d -t 30`.

The agent keeps its key in the `rebroid-host-agent` volume, so it needs no new command. Virtual machines keep running. Open consoles close. A stopping agent waits up to 25 seconds for running changes and then cuts them off, so update while no disk is being copied and no image is uploading.

### Add Docker or Remote Desktop to a host

Both depend on how the agent's container was started, so an agent that runs already must be made again:

- **Docker** needs the host's Docker socket, `-v /var/run/docker.sock:/var/run/docker.sock`. Access to it is the same as root access to the host.
- **Remote Desktop** needs the host's network, `--network host`. Agents started by an earlier version do not have it.

[Update the agent](#update-an-agent) with these lines in the command. With Compose, add them to the service of the agent instead, and run `docker compose up -d -t 30`:

```yaml
network_mode: host
volumes:
  - /var/run/docker.sock:/var/run/docker.sock
```

Keep the volumes that are in the file. The new container finds the key in its volume, so it needs no new command. A new command does the same: select **Docker** on the host's **Settings** page, choose **New enrolment command** and [replace the agent](#replace-an-agent).

To take Docker away from an agent, make it again without the socket.

### Docker of a host is unavailable

While one host does not answer, the Docker pages list the other hosts and name the ones that are missing. **Administration → Docker** shows the state of each host, and changes to a host are refused until it is back. Rebroid connects again by itself.

- **All of the host is away**: see [A host stays unreachable](#a-host-stays-unreachable).
- **Only its Docker is away**: check that Docker runs on the host with `docker info`, and look at the agent's log.
- **The host is not in the list**: its agent has no Docker socket. [Add it](#add-docker-or-remote-desktop-to-a-host). A host over SSH, or one that is turned off, is not listed either.

If the answer to a change is lost, Rebroid says that the change may have been made. Look at the host before you repeat it.

### Replace an agent

Choose **New enrolment command** on the host's **Settings** page. On the host, remove the old agent with `docker rm -f rebroid-host-agent`, then run the command. Do this when the volume with the agent's key is lost, when the host's address for Rebroid changes, or when someone else may have the key. An old agent that still runs elsewhere is refused once the new one takes over. The host keeps its machines' owners, tags and notes.

### A host stays unreachable

Look at the reason on the host's page and at the agent's log:

```bash
docker logs --tail 50 rebroid-host-agent
```

| In the log                                                         | What to do                                                                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `Could not enrol this host` or `Could not connect to Rebroid`      | See the `reason` in the entry:                                                                                                   |
| … `The connection timed out` or `ECONNREFUSED`                     | Nothing answers at the `address` in the entry. Check the address, its port and the firewalls on the way.                         |
| … `HTTP status 404`                                                | Rebroid has no enabled host with an agent, or the address leads to something else. Check that virtual machines or Docker are on. |
| … another `HTTP status`                                            | A proxy on the way does not pass WebSockets on or asks for a sign-in. See [Reverse proxy](deployment.md#reverse-proxy).          |
| `This host is not enrolled` or `A new enrolment command is needed` | [Create a new command](#replace-an-agent). Each works once, within an hour.                                                      |
| `Rebroid refused the connection` with `unknown-host`               | The host was removed, or has a newer agent. Create a new command, or stop this agent.                                            |
| `Rebroid refused the connection` with `not-accepted`               | Turn the host on, on its **Settings** page, and virtual machines or Docker under **Administration → System → Features**.         |
| `Rebroid refused the connection` with `duplicate`                  | Another agent uses the same key, for example on a copy of this host. Stop the one that does not belong, or create a new command. |
| `Rebroid refused the connection` with `incompatible`               | [Update the agent](#update-an-agent).                                                                                            |
| `Rebroid refused the connection` with `not-ready`                  | The new agent does not reach libvirt. Check that libvirt runs on the host, which stays on SSH until then.                        |
| `Rebroid refused the connection` with `other-host`                 | The command ran on another machine than the SSH host it was made for. Run it on that host.                                       |

If the page says that Rebroid cannot accept agent connections, its [keyring](#keyring) is missing. The `rebroid` logs have the details.

### Move Rebroid to another address

Agents keep using the address in their command. If it was a host name, point that name at the new instance after restoring the backup, and they reconnect. Otherwise, [create a new command](#replace-an-agent) for every host.

### Remove a host

Choose **Remove host** on its page, then remove the agent and its key:

```bash
docker rm -f rebroid-host-agent
docker volume rm rebroid-host-agent
```

With Compose, run `docker compose down -v` in the folder of its `compose.yaml` instead.

### If the keyring is lost or a backup leaks

The keys Rebroid uses to prove itself to agents are sealed with the [keyring](#keyring). Someone who has both the database and the keyring, for example from a backup without a passphrase, can pose as Rebroid to your hosts if they also control the address the agents use. In both cases:

1. Set a new keyring without the old key and restart Rebroid. Workflow secrets and the API keys of AI providers sealed with the old key are lost and must be entered again.
2. Create a new command for every host with an agent, and run it there. Until then an agent still trusts the old keys, so stop it if you cannot do this at once.
3. Generate a new key for every SSH host on its page.
4. If a backup leaked, replace the API keys of AI providers at the provider.

## Google Play images

Open **Administration → Docker → Images → Google Play builder**. Choose an Android version and review its source and **Build steps**. The builder works only on the host Rebroid runs on, and needs at least 10 GB free disk and 3 GB of memory for Docker. Only one build runs at a time.

- **Android 16** uses a pinned [Android-Generic](https://gitlab.com/android-generic/vendor_gapps/-/tree/dev/baklava) package set for x86-64. The console shows the versions included in a new image. Play Store updates on a device can change them.
- **Android 13–15** use [MindTheGapps](https://github.com/MindTheGapps).

Google components are proprietary. Build only if you have the right to use them. An unprivileged worker downloads the files on your host and Rebroid reuses verified packages for later builds. If GitLab limits downloads, keep the package cache and retry later.

To try the new Android 16 builder alongside an older image, enter a new tag such as `local/redroid-gapps:16-test`, choose **Build image**, then create a new device with that image. Check Google Play updates, sign-in and the apps you need before switching existing devices.

The current step opens automatically. Select an earlier step to inspect its output, then select the running step to resume following the build. Only recent output is kept, so earlier steps may become unavailable. Search, copy and download apply to the open log.

Built images stay on your host. Google sign-in, Play Protect certification and Play Integrity are not guaranteed.

If a device with a Google Play image shows a black home screen or fails to start after an update, rebuild the image with the same tag, stop the device and choose **Runtime actions → Recreate runtime**. Profiles are kept.

## AI providers

1. Enable **AI** under **Administration → System → Features**.
2. Open **AI providers** and add a provider: OpenAI with an API key, Ollama, or any OpenAI-compatible endpoint. The URL must be reachable from the orchestrator container. API keys are stored encrypted with the [keyring](#keyring).
3. Pick a model and assign it a role: **Device control** for the device agent, **Planning** for workflow drafts, and optionally **Screen understanding** for image interpretation.
4. Run the provider diagnostic. Device control needs a model with structured output or tool calling; screen understanding needs a vision model.
