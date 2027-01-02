# Operations

Run the `docker compose` and `node` commands on this page from the `deploy` directory, unless a section says otherwise.

## Health and logs

**Administration → System → Health** shows the state of every service, and the Rebroid version under **This host**.
**View logs** in a row opens the log of that service's container.

From the host:

```bash
docker compose ps
docker compose logs --tail 200 rebroid
```

`rebroid` is the web console, its HTTPS entry point (nginx) and the orchestrator.
The other services are listed under [Components](deployment.md#components).
To check Rebroid from outside, request `https://<host>:3443/edge-health`.
The OCR service becomes healthy only after its models have loaded, which can take a few minutes on the first start.

### Log level

Rebroid logs warnings and errors by default.
To troubleshoot, open **Administration → System → Logs**, set **Debug** for a service and read its entries on the same page.
Switch back afterwards, because debug logs grow quickly.
The orchestrator, web console, display service and external devices broker each have their own level and apply a change within 30 seconds.
What people did is in the **Audit log** instead.

`REBROID_LOG_LEVEL` in `.env` (`error`, `warn`, `info` or `debug`) sets the level services start with until you save one in the console. nginx, the OCR service and the stream relay follow only this variable.
Apply a change with `docker compose up -d`.
Below `debug`, nginx logs only server errors.

## Notifications and background jobs

The bell in the sidebar keeps what went wrong in this browser tab.
For administrators it also shows what Rebroid does in the background, on every agent: checks for image updates, clean-ups, image downloads and builds, container updates, backups and other [maintenance tasks](#maintenance-tasks).
A job that runs shows its progress.

Click an entry to see what happened: when it ran, who started it, on which agent, and its output, such as why an image could not be removed.
**Find in audit log** opens the matching entries of a job that a person started.
On a large screen, **Open beside the page** keeps the list open on every page, with a search and a filter for problems.

Jobs are kept for 30 days, at most the last 1,000.

## Alerts

Rebroid checks its own host, every host with an [agent](deployment.md#add-a-host-with-an-agent) and their containers once a minute.
**Administration → System → Alerts** lists what is wrong now and what was wrong in the last 90 days.
New alerts also show in the bell and on the Overview of every administrator.

Under **Rules** you choose what counts as an alert:

| Alert                 | Default                              |
| --------------------- | ------------------------------------ |
| CPU, Memory           | Over 90% for 10 minutes              |
| Disk                  | Over 90%, for each disk              |
| Temperature           | CPU over 85 °C for 5 minutes         |
| Lost connection       | An agent is away for 5 minutes       |
| Stopped or restarting | At once                              |
| Unhealthy             | The health check fails for 2 minutes |

An alert ends when a value is 5 points below its limit, or when the host or container is fine again.
Containers of devices and workspaces are left out.
So is a container that ended with code 0, 130, 137 or 143, because that is how one ends that somebody stopped.
Docker also uses 137 when a container ran out of memory, so that is an alert only if the container keeps restarting.

### Send alerts

Alerts are sent nowhere until you add a destination under **Destinations**: ntfy, Discord, Slack, Telegram or a webhook of your own.
Then choose **Send test message**.
Each destination also gets a message when an alert ends.

Workflows can send messages to a destination too, with the step **Send message**.
At first only those of administrators can, until you turn on **Workflows of all accounts may send here** for the destination.
Each account can send 30 of these messages to a destination in 10 minutes, and 20 from one step or with one API token.
A step that sends more fails and says when it can send again.
Alerts do not count towards this limit.

- Everything that begins or ends at once is one message.
- A message that does not arrive is tried again after 1, 5, 15, 60 and 240 minutes, and then dropped.
- Messages name your hosts and containers.
  On a public ntfy server, anyone who knows the topic can read them, so choose one that is hard to guess or use a protected topic.
- The container `rebroid` must reach the server of the destination.
  Redirects are not followed.
- If Rebroid itself or its host is down, nothing is sent.
  For that, check the address under [Health and logs](#health-and-logs) from outside.

A webhook gets a POST request with JSON: `event` is `alerts`, `test` or, when a workflow or an API token sends it, `message`, `text` is the message, and `alerts` holds one entry for each change, with `event` `started` or `ended` and the `alert` itself.

## Troubleshooting

### Android does not start

- Check the logs and **Startup timings** on the device's **Diagnostics** tab.
- If the container exits immediately, check binder support with the [ReDroid host checks](deployment.md#redroid-host-checks).
- If you enabled GPU rendering, switch back to **Software** under **Administration → Android → Defaults** and start the device again.
- If startup fails with "Could not block apps on the device from connecting to it", load the iptables modules on the host as described in [ReDroid host checks](deployment.md#redroid-host-checks), then start the device again.
- If **Health** reports reduced ADB protection for privileged devices, load `xt_owner` and `xt_addrtype` the same way and restart those devices.
- If Android boots but ADB times out, use **Restart display service** under **Administration → Android → Display** (this interrupts open viewers) and retry.
- If Start and Restart both fail, stop the device and choose **Device actions (…) → Recreate runtime**.

### Viewer problems

Open **Streaming settings** in the viewer to see the transport, Android image and latest stream error.

- **Works locally but not remotely.** Check WebSocket support on your proxy and UDP reachability for WebRTC.
  See [Reverse proxy](deployment.md#reverse-proxy).
- **Frozen picture or repeated reconnects.** Switch transport between WebRTC and WebSocket in **Streaming settings**.
  Check `display-sidecar` (or `external-adb`) logs around the time of the failure.
- **WebSocket is active although WebRTC is selected.** Either WebRTC delivered no video, or the device's encoder produces a format the browser cannot play over WebRTC.
  **Streaming settings** shows which.
  After failed connections the viewer tries WebRTC again after 30 minutes, or when you select it again.
- **No audio.** Make sure the app is playing sound and **Sound capture** is on.
  Android 11 and older external devices do not support audio capture.
- **Choppy video on the viewing machine.** Check that hardware video decoding is enabled in the browser.

### Container engine problems

**Administration → Docker** shows failed and slow requests.
**Edit limits** under **Operation limits** changes how many run at once and their timeouts.
On the host:

```bash
docker info
journalctl -u docker.service --since "15 minutes ago"
df -h /var/lib/docker
```

Slow or failing requests usually come from a full disk, an engine restart, memory pressure or heavy image builds on the same host.

### A container does not start

Its page shows the reason:

- **Firewall required**: Rebroid starts [containers](deployment.md#containers) only while the firewall service is available.
  Check that `firewall-agent` runs, and look at **Firewall enforcement** under **Administration → System → Features**.
  `CONTAINER_WORKSPACE_ALLOW_LAN=true` starts containers without it, and lets them reach your LAN.
  On the server of an agent, check that `rebroid-host-firewall` runs.
- **The server is not connected** or **The server with its files was removed**: a container with saved files starts only on the server that has them.
  See [A host stays unreachable](#a-host-stays-unreachable) for the first.
  For the second, delete the container and start a new one.
- **The agent on this container's server cannot run containers now**: the **Settings** page of the agent says what is missing.
- **Limit reached**: the account is at its limit for running containers, for their CPUs and memory, or for open machines.
  Stop another container or machine, or change the [limits](configuration.md#containers).
- **The server does not have enough free memory to start this container**: stop something else on the host, or create the container again with less memory.
- **The container engine does not answer**: see [Container engine problems](#container-engine-problems).
- **No free network address range is left for this container**: other networks use the addresses.
  Set `CONTAINER_WORKSPACE_SUBNETS` to a range that is free in your network.

### The screen of a container stays empty

- **The screen did not load**: if a reverse proxy in front of Rebroid asks for a sign-in of its own, exempt `/w/`.
  See [Reverse proxy](deployment.md#reverse-proxy).
- **Container screens need HTTPS, and this address does not use it**: open Rebroid over HTTPS.
- **The stream relay is not installed** or **The stream relay is not available**: check that the service is part of your `compose.yaml`, look at **Stream relay** on the **Health** page, and read `docker compose logs stream-relay`.

### A console is slow

Open **Picture and connection** in the toolbar.
It shows how many pictures come each second and how late.

- **The host is connected over SSH**: the panel says so.
  Its consoles have no video or sound.
  [Switch it to an agent](deployment.md#add-a-host-over-ssh).
- **Rebroid is open over plain HTTP**: browsers decode video only over HTTPS.
  See [Smooth consoles](deployment.md#smooth-consoles).
- **The quality is Exact**: choose another one.
- **The agent is older than Rebroid**: [update it](#virtual-machine-hosts).
- **The GPU does not work**: look for `The screen encoder` in the log of `rebroid` or of the agent.
  The CPU encodes meanwhile.
  `VM_CONSOLE_VIDEO=software` keeps it that way.

If RDP is the slow one, see [RDP](deployment.md#rdp): it depends on the guest.

### A console has no sound

- **There is no Sound button.** The machine has no sound card, or got one while it was running: shut it down and start it again.
  See [Console sound](deployment.md#console-sound).
  The agent of its host may also be older than Rebroid: [update it](#update-an-agent).
  A host connected over SSH has no sound.
- **Rebroid is open over plain HTTP**: browsers decode the sound only over HTTPS.
- **There is a button but no sound**: check that sound is on in the toolbar and in the browser's tab, and that the guest plays through its sound card.

### RDP does not connect

- **There is no choice between Console and RDP.** It is there while the virtual machine runs, for accounts that may control its console and use its clipboard.
  On the host Rebroid runs on, it needs the `stream-relay` service.
- **The guest's address is not known.** The host found no IP address.
  An administrator can choose **Enter address**.
- **RDP of the guest could not be reached.** Check that Remote Desktop is on in the guest, that the guest's firewall allows port 3389, and that the libvirt host reaches the guest's address.
  An agent of an earlier version must be [recreated](#add-virtual-machines-docker-or-rdp-to-a-host) first.
- **The certificate of the guest changed.** This is normal after Windows was installed again or renewed its certificate.
  Compare the two fingerprints before you choose **Trust and connect**.

### A remote desktop does not connect

Open the **Diagnostics** tab of the remote desktop and choose **Run check**.
It shows at which step the connection fails:

- **Look up the host name**: the server that connects cannot resolve the name.
- **Check that Rebroid is allowed to connect**: the address belongs to the Rebroid server, the server of the agent, their containers or a special range.
  For the Rebroid server itself, an administrator can [allow SSH](deployment.md#ssh-to-the-rebroid-server).
  The others are always refused.
- **Connect to the port**: check that the computer is on, that its RDP, VNC or SSH server runs, and that its firewall allows the port from the server that connects, not from your browser.
- **Get an answer over** the protocol: something else listens on this port, or an SSH server offers only encryption that Rebroid does not support.

If the check passes and the connection still does not open:

- **It showed another certificate or host key**: this is normal after the computer was installed again.
  Compare the two fingerprints before you choose **Trust and connect**.
- **The sign-in was refused**: Rebroid does not try again by itself, so that the account is not locked.
  For SSH, **Your last attempts** on the same tab shows the ways to sign in that the server accepts.
  For VNC, the server may need encryption or a user account, which is not supported yet.

### No internet through an egress gateway

Open the gateway under **Administration → Networking → Egress gateways** to see what is wrong, then see its [troubleshooting](egress-gateways.md#troubleshooting).

### APK uploads fail

Check **Max APK size** under **Administration → Android → Defaults** and the request body limit of your [reverse proxy](deployment.md#reverse-proxy), which must be at least 513 MiB for 512 MB APKs.
The error in the console includes a request ID you can search for in the `rebroid` logs.

### APK uploads are slow

If the speed stays far below your upload bandwidth and the proxy is nginx or Nginx Proxy Manager with HTTP/2, raise `client_body_buffer_size` on the proxy.
See [Reverse proxy](deployment.md#reverse-proxy).

## Backups

Administrators back up and restore Rebroid under **Administration → System → Backups**.
A backup is one zip file that brings back this Rebroid, but not the machines that it runs.
It is small, and making one stops nothing.

| Part                | In every backup                                                                                             | Not included                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Rebroid             | Accounts, groups, API tokens, settings, activity log, alerts, maintenance tasks and the keys for stored secrets | Sessions: everyone signs in again                                |
| Android             | Devices, profiles, egress gateways, external devices and their ADB key                                      | The data of devices                                              |
| Virtual machines    | Hosts, their SSH keys, templates, owners, tags and notes, and the [definitions](#definitions-of-virtual-machines) of machines, networks and storage | Disks and snapshots |
| Containers          | Workspaces, registries and containers                                                                       | The profiles of containers                                       |
| Remote desktops     | All, with saved sign-ins                                                                                    |                                                                  |
| Workflows           | Workflows, schedules, webhooks, run history and AI providers                                                |                                                                  |
| Docker              | Settings, agents and measurements                                                                           | Containers, images and volumes                                   |
| Image builds        | Recipes and history                                                                                         |                                                                  |
| Uploaded files      | APKs and files for image builds, unless you turn them off                                                   |                                                                  |

What is not included takes much more space, so [back it up on its own](#files-and-disks-of-machines).

Backups are kept in the `backups` volume.
To keep them on another disk, mount a folder of the host instead, for example in `compose.override.yaml`:

```yaml
services:
  rebroid:
    volumes:
      - /srv/rebroid-backups:/app/backups
```

**Keep backup files private, or set a passphrase.** Without one, anyone who has the file can read accounts, workflows, settings and the keys inside.
The keys open sign-ins saved for remote desktops, SSH keys of hosts, workflow inputs, webhook URLs, the variables of containers, and the keys of AI providers and agents.
A passphrase encrypts the whole backup.
The version of Rebroid, the date and the numbers of uploaded files and definitions stay readable, so that the list can show them.
In backups of v1.0.0 and earlier, the passphrase encrypts only the keys.

### Create a backup

1. Choose **Create backup**.
2. Choose whether to include **Uploaded files**: APKs and files for image builds.
   Without them, they have to be uploaded again after a restore.
3. Optionally turn on **Encrypt with a passphrase** and enter at least 12 characters.
   You then need the passphrase to restore, and it cannot be recovered.

The page shows progress until the backup finishes.
Then download it, or copy it from the host:

```bash
docker compose cp rebroid:/app/backups/rebroid-backup-20261213T101500Z.zip .
```

### Restore a backup

A restore replaces all of Rebroid's state with the backup and signs everyone out.
A newer release can restore a backup from an older one, but not the other way round.
The list names the version that a newer backup needs.
Nothing changes until the file and its passphrase have been checked.

**Before you restore**, check `.env`:

- If it sets `MFA_ENCRYPTION_KEY`, remove it and restore from the command line.
  The backup brings its own key.
  Without the variable, accounts with MFA cannot sign in until the restore is done.
- If you use [your own keyring file](configuration.md#keyring), it must hold every key of the backup's keyring, because a restore does not change your file.
  Add the missing keys, or remove `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE` to use the keyring of the backup, and apply the change with `docker compose up -d`.

**From the console.** Under **Administration → System → Backups**, choose **Restore** on a backup, or **Upload** a backup from another host first.
Rebroid checks the backup and shows what will change.
When you confirm, it waits up to five minutes for running workflows, image builds and image pulls to finish, stops every device and container, restarts and applies the restore.
A container that does not save its files loses them, and the check names it.
If that work takes longer, the restore stops and names it, and nothing changes.
A backup made by v1.0.0 or earlier may hold the data of devices, and its restore puts that back too.
For such a backup, **Keep current device data** copies the current data of the devices first, so that a failed restore can put it back.
Turn it off only when there isn't enough space.

**On a new host.** Install Rebroid, sign in with the initial administrator password and drop the backup on the **Backup** step of the setup.
The step is there only while the new instance is empty.
If the check says that the server lacks the GPU of the backup, choose another under **Administration → Android → Defaults** after the restore.

**From the command line.** Use this when the console is unavailable.
It takes the name of a file in the `backups` volume:

```bash
docker compose stop
docker ps -q --filter label=com.rebroid.component=runtime | xargs -r docker stop
docker compose run --rm --no-deps rebroid restore --file rebroid-backup-20261213T101500Z.zip
docker compose up -d
```

It asks for the passphrase if the backup has one.
To restore a file from elsewhere on the host, mount it:

```bash
docker compose run --rm --no-deps -v "$PWD/backup.zip:/tmp/backup.zip:ro" rebroid restore --file /tmp/backup.zip
```

| Option                          | Effect                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `--passphrase-file <file>`      | Reads the passphrase from a file, which you mount the same way.              |
| `--discard-current-device-data` | Keeps no copy of the device data that an older backup replaces, for when there isn't space for it. |
| `--force`                       | Skips the check that Rebroid, its devices and containers are stopped.        |

The command exits with `0` when the restore succeeded, `1` when it failed and was rolled back, and `2` when it refused to start and changed nothing.
If a restore was interrupted, for example by a host crash, the next start or `restore` run only undoes it.
Run the restore again afterwards.

**After a restore:**

- Every device and container is stopped.
  Those whose volumes are on this host have their files as before.
  The others start empty, and the result of the restore names them.
  To bring files from another host, [copy their volumes](#files-and-disks-of-machines).
- Devices whose Android image is not on this host, such as a Google Play image built on the old host, need the image built again before they start.
  Phones and VMs must be connected and verified again.
- Devices keep their egress gateway, which Rebroid finds by the name of its VPN container.
  Until a container with that name runs on this host, those devices have no internet.
  Start it, or set the devices to **Direct**.
- API tokens revoked after the backup was made work again.
  Revoke them again.
- Virtual machine hosts are the ones of the time of the backup.
  Add hosts that were added since, and remove hosts that were removed since.
  Agents reconnect by themselves if the address they use leads to this instance.
  A host whose agent was replaced since needs a [new command](#replace-an-agent).
- If the backup holds an external ADB key and you did not use the command line, run `docker compose restart external-adb` so that the broker uses it.
- The replaced state is kept in a `pre-restore-<time>` folder in the `backups` volume, and replaced device data in volumes with the label `com.rebroid.component=pre-restore`.
  Delete them once you no longer need them.

### Definitions of virtual machines

A backup holds the libvirt XML of the machines, networks and storage pools of every host that was connected.
A restore does not use it, because the hosts keep their own.
It is for a host that you lost: with it and the disks, you can set up the machines on another one.

1. Choose **Download definitions** in the menu of a backup.
   An encrypted backup asks for its passphrase.
2. Put the disks at the same paths on the new host, or change the paths in the files.
3. On the new host, define the storage and the networks first, and then the machines:

```bash
virsh -c qemu:///system pool-define storage/<name>.xml
virsh -c qemu:///system net-define networks/<name>.xml
virsh -c qemu:///system define machines/<name>.xml
```

Most hosts already have a network named `default`, and then `net-define` refuses the file of yours.
Keep the one of the new host, or remove it first with `net-destroy default` and `net-undefine default` if yours had other settings.

Passwords of consoles are not in the files, so set them again.
**Skipped** in the list counts the hosts that did not give all their definitions, because they were away or have an older agent.
The [details of the backup](#notifications-and-background-jobs) in the bell name them.

### Files and disks of machines

These are not in a backup of Rebroid.
Copy them while the machine is stopped.

**Virtual machines.** Their disks stay on their hosts.
A backup of Rebroid holds their [definitions](#definitions-of-virtual-machines).
See [Machine backups](user-guide.md#machine-backups).

**Android devices and containers** keep their files in Docker volumes.
List those of a device or of all containers.
The ID of a machine is in the address of its page, and the volume of a container has it in its name:

```bash
docker volume ls --filter label=com.rebroid.application-id=<device ID>
docker volume ls --filter label=com.rebroid.kind=container-workspace
```

A device has one volume for each profile.
To write a volume to a file in the current folder, run this next to your `compose.yaml`:

```bash
volume=<name of the volume>
image=$(docker compose images -q rebroid)
docker run --rm --entrypoint tar -v "$volume:/data:ro" -v "$PWD:/backup" "$image" \
  --create --file="/backup/$volume.tar" --directory=/data --numeric-owner --xattrs --xattrs-include='*' --acls --sparse .
```

To put the files back, on the same host or on a new one:

1. On a new host, [restore the backup of Rebroid](#restore-a-backup) first.
   Then start the machine and stop it again, so that Rebroid makes its volume.
2. Find the volume with the commands above.
   Its name can differ from the one on the old host.
3. Empty the volume and unpack the file into it.
   This deletes what the volume holds now:

```bash
archive=<name of the file>
volume=<name of the volume>
image=$(docker compose images -q rebroid)
docker run --rm --entrypoint sh -v "$volume:/data" "$image" -c 'find /data -mindepth 1 -delete'
docker run --rm --entrypoint tar -v "$volume:/data" -v "$PWD:/backup:ro" "$image" \
  --extract --file="/backup/$archive" --directory=/data --numeric-owner --same-owner --preserve-permissions --xattrs --xattrs-include='*' --acls
```

### Manual copy

To copy the state without the backup feature, stop the stack and every device, and copy these volumes.
Their names start with the name of the folder with your `compose.yaml`, such as `deploy_` or `rebroid_`:

| Volume                 | Contents                                                     |
| ---------------------- | ------------------------------------------------------------ |
| `web-data`             | Accounts, sessions, MFA key, device icons, TLS certificate.  |
| `orchestrator-data`    | Devices, workflows, run history, settings.                   |
| `orchestrator-keys`    | [Keyring](#keyring) for the secrets in `orchestrator-data`.  |
| `orchestrator-uploads` | Uploaded APKs.                                               |
| `shared-secrets`       | Internal service secrets.                                    |
| `external-adb-keys`    | The broker's ADB identity, trusted by your external devices. |

Copy `web-data`, `orchestrator-data` and `orchestrator-keys` together, because they reference each other.

The files of devices and containers are in [volumes of their own](#files-and-disks-of-machines).

## Maintenance tasks

**Administration → System → Maintenance tasks** lists the scheduled work of each feature.
Each built-in task has a schedule that you can change, a switch and **Run now**.
Add your own with **New task**.

| Feature          | On from the start                                                                                       | Off until you turn it on                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Docker           | Remove unnamed images that nothing uses. [Check for image updates](user-guide.md#docker-hosts).         | Remove stopped containers, unused networks or unused unnamed volumes that are not Rebroid's, or all of it at once. Measure volume sizes. |
| Android          | Remove leftover APK files and old logs.                                                                 |                                                                                                                                          |
| Workflows        | Remove the history of old runs.                                                                         |                                                                                                                                          |
| Virtual machines | Remove the owner, tags, note and linked remote desktops of machines that no host has shown for a while. |                                                                                                                                          |
| Containers       | Remove images of the built-in apps and desktops that an earlier release downloaded and nothing uses.    | Download the images of your workspaces ahead of the first start. Each can take a few GB.                                                 |
| Image builder    | Remove leftovers of interrupted builds and old build history.                                           |                                                                                                                                          |
| Other            | [Check for a new Rebroid release](deployment.md#updates).                                               |                                                                                                                                          |

With [agents](deployment.md#add-a-host-with-an-agent), **Runs on** says where each task works:

- **Check for image updates** and the Docker clean-ups work on the agents that you choose.
  The check starts with all agents, and each clean-up with this server only, so it removes nothing elsewhere until you say so.
- **Measure Docker volume sizes** also works on the agents that you choose, and starts with this server only.
- Every other built-in task works on this server only.
- A task for a virtual machine works on the agent of that machine.

To choose the agents of a Docker task, edit it and set **Agents**:

- **All agents** includes the ones that you add later.
  An agent that is not connected when the task runs is skipped.
- **Chosen agents** are only those you select.
  If one of them is not connected, the others still do their part, and the task fails and names the one that is missing.

For another schedule on some agents, add the same task again with **New task**.
What a clean-up removes is set once for all agents, on the [**Clean-up**](user-guide.md#clean-up-docker) page.

To start or shut down a virtual machine on a schedule, add a task with that action and choose the machine.
No built-in task removes the saved files of a container, takes a snapshot or changes a virtual machine host.
Remote desktops leave nothing behind and have no task.

## Docker volume sizes

**Administration → Docker → Volumes** shows the size of each volume, on this server and on agents.
Measuring reads every file, so Rebroid measures only when you ask: choose **Measure sizes** for the volumes in the list, select some and choose **Measure selected**, or open one and choose **Measure**.
To measure on a schedule, turn on the task **Measure Docker volume sizes** under [**Maintenance tasks**](#maintenance-tasks), and choose its agents there.

An agent measures with its own image and downloads nothing.
The sizes stay visible while it is not connected.

If a volume shows **Couldn't measure**, open it to see the reason, for example a host folder that no longer exists.

To free space, select volumes and choose **Remove selected**, or open one and choose **Remove**.
This deletes their data.
Volumes that a container mounts or that hold data of an existing device stay: delete those with the device or its profile.
Volumes of deleted devices show **Removed machine**, and **Show only these** lists them.

## Stored state

Rebroid updates its databases when it starts after an update.
Going back to an older release is not supported, and it does not start on the newer databases.
To undo an update, put back the `compose.yaml` and `REBROID_IMAGE_TAG` of the older release, or check that release out, and [restore a backup](#restore-a-backup) made before the update from the command line.

To start over instead, use one of the reset scripts.
They are in the `scripts` folder of the repository and need Node.js on the host.
If you installed with only a `compose.yaml`, clone the repository and replace `../scripts` below with the path of its `scripts` folder.
The scripts use `docker`, or `podman` when Docker is missing.
Set `CONTAINER_ENGINE` to choose.

**A reset deletes data and cannot be undone.** Without `--execute`, a script only lists what it would remove.
Check the list carefully if the host has more than one Rebroid: the scripts find volumes by name and other resources by label, so they include those of every Rebroid on the host.
Both keep the `backups` volume.

If you use [egress gateways](egress-gateways.md), first set their devices to **Direct** and delete the gateways in the console.
A VPN container that is still attached to a gateway keeps its network in use, and the script stops there with data left over.

### Orchestrator reset

Removes devices with their data, containers with their profiles, workflows with their schedules and webhooks, run history, egress gateways, uploaded APKs, the images Rebroid built, and the list of virtual machine hosts with the owners, tags and notes of their machines.
The virtual machines themselves stay on their hosts.
Keeps accounts, secrets, settings and the broker's ADB keys.
External devices and virtual machine hosts must be added again.

```bash
docker compose down
node ../scripts/reset-orchestrator-state.mjs
node ../scripts/reset-orchestrator-state.mjs --execute
docker compose up -d
```

The script runs the image `ghcr.io/maeek/rebroid/app:latest`.
To use the release you have, set `RESET_HELPER_IMAGE`, for example to `ghcr.io/maeek/rebroid/app:v1.0.0`.

### Full reset

Removes the same, except images, and also accounts, settings, generated secrets and the broker's ADB keys.
You get a new initial administrator password, and external devices must approve the new ADB key.

```bash
docker compose down
docker ps -q --filter label=com.rebroid.managed=true | xargs -r docker stop
node ../scripts/reset-all-state.mjs
node ../scripts/reset-all-state.mjs --execute
docker compose up -d
```

## Turn off Android, Containers or Docker

Turning off **Android**, **Containers** or **Docker** under **Administration → System → Features** first shows what it stops.
Turning off Docker turns off Android and Containers too.

- **Android**: Rebroid lets the running work of each device finish, then stops the device and removes its container and network.
  Connected phones and VMs are detached.
  Profiles, records and enrollments stay, so the devices come back stopped when you turn Android on again.
  While Android is off, workflows on devices do not run, and their schedules are skipped.
- **Containers**: Rebroid stops every container people made under **Machines** and removes it with its network.
  The profiles stay, so the containers come back stopped.
  Turning off **Firewall enforcement** also stops running containers, unless they may reach your LAN.
- **Docker**: the Docker pages, image pulls and image builds are unavailable, also for other hosts.

The [maintenance tasks](#maintenance-tasks) of a feature that is off are hidden and do not run.

The row reads **Turning off…** meanwhile.
If a step fails, it reads **Sync failed**: fix the cause, for example a stopped container engine, and choose **Retry**.
Turning the feature on again cancels what is left.

## Keyring

The keyring encrypts secret workflow inputs, webhook URLs, the keys for virtual machine hosts, the API keys of AI providers, the addresses that [alerts](#alerts) are sent to, the environment variables of [workspaces](user-guide.md#workspaces) and the sign-ins saved for [remote desktops](user-guide.md#remote-desktops).
Rebroid creates it in the `orchestrator-keys` volume.
You can also use [a file of your own](configuration.md#keyring).

If you lose the keyring, encrypted values cannot be recovered.
Rebroid then starts, but cannot use them, and does not make a new keyring while they exist.
[Backups](#backups) include it.

To rotate, take a backup, then add a new random key of 64 hex digits at the start of the file, separated by a comma, and restart Rebroid.
For the keyring Rebroid created:

```bash
docker compose exec rebroid node -e "const fs = require('fs'), file = '/app/workflow-secrets/input-keys'; fs.writeFileSync(file, require('crypto').randomBytes(32).toString('hex') + ',' + fs.readFileSync(file, 'utf8'))"
docker compose restart rebroid
```

New values use the first key.
Existing values keep their old key until you save them again, such as the API key of an AI provider.
Remove an old key only when nothing uses it, including backups you may still restore.

## External ADB key rotation

**Broker ADB key**, which your phones and VMs trust:

1. Turn off **External devices** under **Administration → System → Features**.
2. Delete the key and let the broker make a new one.
   The console is away for a moment.
   `deploy` is the name of the folder with your `compose.yaml`:

   ```bash
   docker compose rm -sf external-adb rebroid
   docker volume rm deploy_external-adb-keys
   docker compose up -d
   ```

3. On each device, revoke USB debugging authorizations and approve the new key.
4. Turn **External devices** back on and verify each device.
   Remembered devices verify by themselves once they accept the new key.

**Broker service secret**, which Rebroid and the broker share:

```bash
docker compose stop external-adb rebroid
docker compose run --rm --no-deps --entrypoint rm rebroid /app/secrets/external-adb/broker-secret
docker compose up -d
```

## Virtual machine hosts

These sections are about hosts connected through an [agent](deployment.md#add-a-host-with-an-agent).
Run the commands on that host.

### Zones

A zone says which accounts can create and start machines on which agents, and open [remote desktops](#remote-desktops-through-an-agent) from there.
At first there is one, **Default**, with every agent and every account, so nothing is limited.
Administrators can use every agent and need no zone.

1. Open **Administration → Agents → Zones** and choose **Add zone**.
2. Choose its agents.
   The server that Rebroid runs on is one of them.
3. Choose everyone, or the groups and accounts that can use these agents.
4. Take the agents out of **Default** if only the people of the new zone are to use them.

An agent, an account and a group can be in several zones, and an account can use the agents of all of its zones.
With more than one zone, you can also choose them when you add an agent, on the **Settings** page of an agent, and on the pages of an account and of a group.

Somebody who loses an agent can still open, stop and delete their machines there, but not start them.
Rebroid stops nothing by itself, and tells you who loses what before you save.
What an account may do at all stays a matter of its [permissions](user-guide.md).

Zones limit nothing while **Agents** is turned off.

### Remote desktops through an agent

[Remote desktops](deployment.md#remote-desktops) connect from the server that Rebroid runs on.
An agent can open them too, for computers that only its own server can reach.

1. Open **Administration → Agents**, choose the agent and open **Settings**.
2. Turn on **Remote desktops** under **Features**, and save.
   It is off at first.

Everybody who can [use this agent](#zones) and has the permission **Remote desktops: Add and change** can then reach every computer in the network of that server, on any port.
The server of the agent itself and its containers stay refused, also for SSH.
To open a terminal on it, connect to it from another server.

The agent needs the host's network, `--network host`, as the command in the console sets it.
Turning the switch off closes the open connections through the agent.
Losing a zone closes none, but no new one opens.

### Turn agents off

**Agents** under **Administration → System → Features** disconnects every other server at once, also those over SSH.
The Agents pages, the choice of an agent and everything on those servers then disappear from the console.
Virtual machines and containers there keep running, and Rebroid keeps their owners, tags and notes.

To leave one server alone, turn it off on its **Settings** page instead.

An agent that Rebroid turned away keeps running and tries again: after 30 seconds at first, and every 2 minutes later.
So after you turn agents on again, it takes up to 2 minutes until all of them are back.
Restart an agent to have it back at once.
An agent of v1.0.0 tries every 30 seconds.

### Update an agent

A host's page shows the version of its agent.
Update Rebroid first.
It keeps working with older agents, so the hosts can follow one by one: the [notes](../CHANGELOG.md) of each release say from which version, and what an older agent cannot do.
Then run this, with your release in place of `vX.Y.Z`:

```bash
IMAGE=ghcr.io/maeek/rebroid/host-agent:vX.Y.Z
docker pull $IMAGE
docker stop -t 90 rebroid-host-agent && docker rm rebroid-host-agent
docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \
  --network host \
  --read-only --tmpfs /tmp:size=64m \
  --cap-drop ALL \
  --cap-add DAC_OVERRIDE --cap-add FOWNER \
  --cap-add SETUID --cap-add SETGID --cap-add KILL \
  --security-opt no-new-privileges:true \
  --memory 2g --memory-swap 2g --pids-limit 4096 \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  -v rebroid-host-agent:/var/lib/rebroid-agent \
  -v /var/run/libvirt:/var/run/libvirt \
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \
  -v /dev/dri:/dev/dri \
  --device-cgroup-rule 'c 226:* rw' \
  $IMAGE
```

If the agent also serves Docker, add this line before `$IMAGE`:

```bash
  -v /var/run/docker.sock:/var/run/docker.sock \
```

If it runs the [containers](deployment.md#containers) of workspaces, add this one too, and replace the firewall beside it:

```bash
  -v rebroid-host-firewall:/run/rebroid-firewall \
```

```bash
IMAGE=ghcr.io/maeek/rebroid/app:vX.Y.Z
docker pull $IMAGE
docker rm -f rebroid-host-firewall
docker run -d --name rebroid-host-firewall --restart unless-stopped \
  --network host \
  --read-only --tmpfs /run:size=1m --tmpfs /tmp:size=1m \
  --cap-drop ALL \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  --security-opt no-new-privileges:true \
  --memory 256m --memory-swap 256m --pids-limit 256 \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  -v rebroid-host-firewall:/run/rebroid-firewall \
  $IMAGE host-firewall
```

Containers keep running meanwhile, and the rules that are in place stay.

With Compose, set the tag in `compose.yaml` and run `docker compose pull && docker compose up -d -t 30`.

The agent keeps its key and the history of the host's resources in the `rebroid-host-agent` volume, so it needs no new enrolment command and the graphs go on.
Virtual machines keep running, but open consoles close.
A stopping agent waits up to 25 seconds for running changes and then cuts them off, so update while no disk is being copied and no image is uploading.

### Add virtual machines, Docker, containers or RDP to a host

They depend on how the agent's container was started, so you have to recreate it:

- **Virtual machines** need the libvirt directories, `-v /var/run/libvirt:/var/run/libvirt` and `-v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro`.
  Add `-v /dev/dri:/dev/dri` and `--device-cgroup-rule 'c 226:* rw'` to encode their [consoles on a GPU](deployment.md#smooth-consoles).
  An agent with `--cap-drop ALL` also needs `--cap-add SETUID --cap-add SETGID --cap-add KILL` for the video and sound of consoles.
  For an agent added for Docker alone, also turn on **Virtual machines** under **Features** on its **Settings** page.
- **Docker** needs the host's Docker socket, `-v /var/run/docker.sock:/var/run/docker.sock`.
  Access to it is the same as root access to the host.
- **Containers** of workspaces need Docker and a firewall beside the agent, `rebroid-host-firewall`.
  Add `-v rebroid-host-firewall:/run/rebroid-firewall` to the agent, and start the firewall as under [Update an agent](#update-an-agent).
  Or create a new enrolment command on the agent's **Settings** page with **Containers in the command**, which has both.
- **RDP** and the other connections to machines need the host's network, `--network host`.
  Agents started by an earlier version do not have it.

[Update the agent](#update-an-agent) with these lines in the command.
With Compose, add them to the service of the agent instead, and run `docker compose up -d -t 30`:

```yaml
network_mode: host
volumes:
  - /var/run/docker.sock:/var/run/docker.sock
```

Keep the volumes that are in the file.
To take Docker away from an agent, recreate it without the socket.

### Docker of a host is unavailable

The Docker pages name a host that does not answer and still show the others.
**Administration → Docker** shows the state of each host.
Changes to a host are refused until it is back.
Rebroid connects again by itself.

- **All of the host is away**: see [A host stays unreachable](#a-host-stays-unreachable).
- **Only its Docker is away**: check that Docker runs on the host with `docker info`, and look at the agent's log.
- **The host is not in the list**: its agent has no Docker socket.
  [Add it](#add-virtual-machines-docker-containers-or-rdp-to-a-host).
  A host over SSH, or one that is turned off, is not listed either.

If Rebroid says that a change may have been made, look at the host before you repeat it.

### Show more disks of a host

An agent sees the disk that holds its own files, which is normally the system disk.
To show the space of another disk on the host's page, [recreate the agent](#update-an-agent) with an empty folder of that disk mounted read-only, for example `-v /mnt/tank/empty:/disks/tank:ro`.
On the server Rebroid runs on, mount it in `rebroid`.

If the page says that the agent is too old to report its resources, [update it](#update-an-agent).

### Replace an agent

Choose **New enrolment command** on the host's **Settings** page.
On the host, remove the old agent with `docker rm -f rebroid-host-agent`, then run the command.
Do this when the volume with the agent's key is lost, when the address of Rebroid changes, or when someone else may have the key.
An old agent that still runs elsewhere is refused once the new one takes over.
The host keeps its machines' owners, tags and notes.

### A host stays unreachable

Look at the reason on the host's page and at the agent's log:

```bash
docker logs --tail 50 rebroid-host-agent
```

| In the log                                                         | What to do                                                                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `Could not enrol this host` or `Could not connect to Rebroid`      | See the `reason` in the entry:                                                                                                   |
| … `The connection timed out` or `ECONNREFUSED`                     | Nothing answers at the `address` in the entry. Check the address, its port and the firewalls on the way.                         |
| … `HTTP status 404`                                                | Rebroid has no host with an agent, or the address leads to something else.                                                       |
| … another `HTTP status`                                            | A proxy on the way does not pass WebSockets on or asks for a sign-in. See [Reverse proxy](deployment.md#reverse-proxy).          |
| `This host is not enrolled` or `A new enrolment command is needed` | [Create a new command](#replace-an-agent). Each works once, within an hour.                                                      |
| `Rebroid refused the connection` with `unknown-host`               | The host was removed, or has a newer agent. Create a new command, or stop this agent.                                            |
| `Rebroid refused the connection` with `not-accepted`               | Rebroid does not use this host now. See [Turn agents off](#turn-agents-off). The agent tries again at least every 2 minutes.     |
| `Rebroid refused the connection` with `duplicate`                  | Another agent uses the same key, for example on a copy of this host. Stop the one that does not belong, or create a new command. |
| `Rebroid refused the connection` with `incompatible`               | [Update the agent](#update-an-agent).                                                                                            |
| `Rebroid refused the connection` with `not-ready`                  | The new agent does not reach libvirt. Check that libvirt runs on the host, which stays on SSH until then.                        |
| `Rebroid refused the connection` with `other-host`                 | The command ran on another machine than the SSH host it was made for. Run it on that host.                                       |

If the page says that Rebroid cannot accept agent connections, its [keyring](#keyring) is missing.
The `rebroid` logs have the details.

### Move Rebroid to another address

Agents keep using the address in their command.
If it was a host name, point that name at the new instance after restoring the backup, and they reconnect.
Otherwise, [create a new command](#replace-an-agent) for every host.

### Remove a host

Choose **Remove host** on its page, then remove the agent and its key:

```bash
docker rm -f rebroid-host-agent
docker volume rm rebroid-host-agent
```

With Compose, run `docker compose down -v` in the folder of its `compose.yaml` instead.

If it ran [containers](deployment.md#containers), they keep running there without Rebroid.
Delete them in Rebroid before you remove the agent, or remove them on the host, with the firewall and the saved files:

```bash
docker rm -f $(docker ps -aq --filter label=com.rebroid.kind=container-workspace)
docker network rm $(docker network ls -q --filter label=com.rebroid.kind=container-workspace)
docker volume rm $(docker volume ls -q --filter label=com.rebroid.kind=container-workspace)
docker rm -f rebroid-host-firewall
docker volume rm rebroid-host-firewall
```

The rules of the firewall stay on the host until it restarts.
They only ever block, but restart the host before you add an agent there again, so that new containers are not under old rules too.

### If the keyring is lost or a backup leaks

The keys Rebroid uses to prove itself to agents are encrypted with the [keyring](#keyring).
Someone who has both the database and the keyring, for example from a backup without a passphrase, can pose as Rebroid to your hosts if they also control the address the agents use.
In both cases:

1. Replace the keyring with a new key and restart Rebroid.
   If you use a file of your own, write the key there instead.
   Secret workflow inputs, webhook URLs, the API keys of AI providers, the settings of workspaces with environment variables and the sign-ins saved for remote desktops are lost and must be entered again.
   On the host of Rebroid, in `deploy`:

   ```bash
   docker compose exec rebroid node -e "require('fs').writeFileSync('/app/workflow-secrets/input-keys', require('crypto').randomBytes(32).toString('hex'), { mode: 0o600 })"
   docker compose restart rebroid
   ```

2. Create a new command for every host with an agent, and run it there.
   Until then an agent still trusts the old keys, so stop it if you cannot do this at once.
3. Generate a new key for every SSH host with **Re-key** on its **Settings** page, and add it on the host.
4. If a backup leaked, replace the API keys of AI providers at the provider, and the passwords in the environment variables of workspaces.

## Google Play images

Open **Administration → Docker → Images → Google Play builder**, choose an Android version and choose **Build image**.
The image is built on the host Rebroid runs on and stays there.
This needs at least 10 GB of free disk and 3 GB of memory for Docker.
Only one build runs at a time.

- **Android 16** uses a pinned [Android-Generic](https://gitlab.com/android-generic/vendor_gapps/-/tree/dev/baklava) package set for x86-64.
  Play Store updates on a device can change the included versions.
- **Android 13–15** use [MindTheGapps](https://gitlab.com/MindTheGapps/vendor_gapps).

Google components are proprietary.
Build only if you have the right to use them.
Google sign-in, Play Protect certification and Play Integrity are not guaranteed.
Later builds reuse the downloaded packages.
If GitLab limits downloads, keep the package cache and retry later.

To try a new image beside an older one, enter a new tag such as `local/redroid-gapps:16-test` and create a new device with it.
Check Google Play, sign-in and the apps you need before you switch existing devices.

If a device with a Google Play image shows a black home screen or fails to start after an update, rebuild the image with the same tag, stop the device and choose **Device actions (…) → Recreate runtime**.
Profiles are kept.

## AI providers

1. Turn on **AI** under **Administration → System → Features**.
2. Open **Administration → Integrations → AI providers** and choose **Add provider**: OpenAI with an API key, Ollama, or any OpenAI-compatible server.
   The `rebroid` container must reach its address.
3. Add a model and choose what to use it for: **Device control** for the AI agent, **Planning** for workflow drafts, and optionally **Screen understanding** for screenshots.
   Device control needs a model with structured output or tool calling, and screen understanding needs a vision model.
4. Choose **Check connection**.
