# Configuration

Rebroid runs without configuration.
It generates its secrets, the TLS certificate and the first administrator password on first start, and most settings are in the console under **Administration**.
This page lists the environment variables for the rest.
Most installs need only `REBROID_IMAGE_TAG`, `REBROID_TLS_HOSTS` and `TZ`.

## Setting variables

Put variables in `deploy/.env`, one `NAME=value` per line, and apply them from the `deploy` directory:

```bash
cp .env.example .env    # once
docker compose up -d
```

All variables go in this file, whichever service uses them.
The `rebroid` service reads the whole file.
The other services get only the variables in their sections below, so passwords and keys in `.env` stay in `rebroid`.

The small Compose files of the [quick start](../README.md#quick-start) are different: they give `.env` only to `rebroid`.
Change ports, image tags and the engine socket in `compose.yaml` itself, and write the variables of another service under `environment` of that service.
If you set `CONTAINER_WORKSPACE_SUBNETS`, give `stream-relay` the same value as `WORKSPACE_SUBNETS`.

For other changes, such as joining a proxy's network or removing a published port, create `deploy/compose.override.yaml`.
Compose loads it automatically unless `COMPOSE_FILE` is set; then add it to that list.

In the tables:

- **UI** marks a setting that is also in the console.
  The variable gives only its first value, and a saved value wins.
  The console saves these settings together, for the first time when you choose what Rebroid runs, so set the variables before that.
  `REBROID_LOG_LEVEL`, `EXTERNAL_ADB_TCP_ENDPOINTS` and the `DOCKER_*` limits apply until you save that setting itself.
- Ranges are inclusive.
  A service does not start when a number is out of range.

## Compose and host

Compose uses these for images, ports, files and the log level.

| Variable                           | Default                                                  | Values                           | Description                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPOSE_FILE`                     | `compose.yaml`, and `compose.override.yaml` if it exists | File names separated by `:`      | Compose files to run, such as `compose.yaml:compose.proxy.yaml:compose.usb.yaml`.                                                                                                                                                                                                                                         |
| `REBROID_IMAGE_TAG`                | `latest`                                                 | Release tag, such as `v1.0.0`    | Release to pull and run. Set it to the release you checked out.                                                                                                                                                                                                                                                           |
| `REBROID_LOG_LEVEL`                | `warn`                                                   | `error`, `warn`, `info`, `debug` | **UI.** Log level of the services. **Administration → System → Logs** changes it for the orchestrator, web console, display service and external devices broker, each on its own. `stream-relay`, `ocr-sidecar` and nginx follow only the variable. nginx logs every request at `debug` and only server errors otherwise. |
| `REBROID_HTTPS_PORT`               | `3443`                                                   | Port                             | Host port of the console, which host agents use too.                                                                                                                                                                                                                                                                      |
| `CONTAINER_ENGINE_SOCKET`          | `/var/run/docker.sock`                                   | Host path                        | Socket of the rootful container engine, such as `/run/podman/podman.sock`.                                                                                                                                                                                                                                                |
| `DISPLAY_WEBRTC_UDP_PORT`          | `40000`                                                  | Port                             | UDP port for virtual device video, on the host and in `display-sidecar`.                                                                                                                                                                                                                                                  |
| `EXTERNAL_DISPLAY_WEBRTC_UDP_PORT` | `40002`                                                  | Port                             | UDP port for external device video, on the host and in `external-adb`.                                                                                                                                                                                                                                                    |
| `REBROID_PROXY_BIND_ADDRESS`       | `127.0.0.1`                                              | Host IP                          | With `compose.proxy.yaml`: interface both HTTPS ports are published on.                                                                                                                                                                                                                                                   |
| `REBROID_WEBRTC_BIND_ADDRESS`      | `127.0.0.1`                                              | Host IP                          | With `compose.proxy.yaml`: interface the WebRTC UDP ports are published on.                                                                                                                                                                                                                                               |
| `EXTERNAL_ADB_USB_GID`             | `1000`                                                   | Numeric group ID                 | With `compose.usb.yaml`: group that can read and write the USB devices of Android phones.                                                                                                                                                                                                                                 |
| `EXTERNAL_ADB_USB_SOURCE`          | `/dev/bus/usb`                                           | Host path                        | With `compose.usb.yaml`: host USB device directory.                                                                                                                                                                                                                                                                       |

The image archive and reset scripts read `CONTAINER_ENGINE` from your shell: `docker`, `podman` or a path to either.
By default they use `docker`, or `podman` when Docker is missing.

## `rebroid`

The orchestrator, the web console and nginx.

### Access

| Variable                  | Default   | Values                                  | Description                                                                                                                                                                              |
| ------------------------- | --------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REBROID_TLS_HOSTS`       | empty     | Host names and IPs, comma-separated     | Names browsers use to open Rebroid, besides `localhost` and `127.0.0.1`. Other names are refused with `421`. The generated certificate covers these names, and a change makes a new one. |
| `REBROID_TRUSTED_PROXIES` | empty     | IPs and CIDRs, comma-separated          | Reverse proxies allowed to set `X-Forwarded-For`. See [Client addresses](deployment.md#client-addresses).                                                                                |
| `REBROID_TLS_CERT_DAYS`   | `825`     | Days                                    | Validity of a newly generated certificate.                                                                                                                                               |
| `INITIAL_ADMIN_PASSWORD`  | generated | Text                                    | First password of `admin`, used only when the account database is created. Remove it after the first sign-in.                                                                            |
| `TZ`                      | `UTC`     | IANA time zone, such as `Europe/Warsaw` | Time zone of Rebroid and of the Android devices and containers it starts.                                                                                                                |

### Devices

| Variable                             | Default                                                                  | Values                                                       | Description                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `CONTAINER_IMAGE`                    | `redroid/redroid:16.0.0-latest`                                          | Image reference                                              | **UI.** Android image for new virtual devices.                                                                              |
| `DEFAULT_INACTIVITY_TIMEOUT_SECONDS` | `900`                                                                    | `-1` to `86400`                                              | **UI.** Stop idle devices after this many seconds. A device that a workflow uses is not idle. `-1` never stops them.                                                   |
| `MAX_APK_UPLOAD_SIZE_MB`             | `100`                                                                    | `1` to `512`                                                 | **UI.** Largest APK accepted.                                                                                               |
| `EXTERNAL_ADB_TCP_ENDPOINTS`         | empty                                                                    | `IP:port` entries and IPv4 CIDRs, comma-separated, up to 128 | **UI.** Network addresses external devices may be connected from. `external-adb` reads it too.                              |
| `GAPPS_PATCHER_IMAGE`                | `localhost/rebroid/gapps-patcher:local`                                  | Image reference                                              | Worker image for [Google Play images](operations.md#google-play-images). Rebroid builds it on first use when it is missing. |
| `EGRESS_ADAPTER_IMAGE`               | `ghcr.io/maeek/rebroid/egress-adapter` with the release tag, or `latest` | Image reference                                              | Adapter image for egress gateways. Pulled when the first gateway starts if it is not on the host.                           |
| `EGRESS_EXIT_IP_URL`                 | `https://ipinfo.io/json`                                                 | HTTP or HTTPS URL                                            | Service that tells the exit IP and country of a gateway. Asked only when an administrator tests the gateway.                |

### Android runtime

| Variable                                     | Default                       | Values                                          | Description                                                                                                       |
| -------------------------------------------- | ----------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `REDROID_CONTAINER_PROFILE`                  | `restricted`                  | `privileged`, `restricted`, `hardened`          | **UI.** How Android containers start. See [Android container profiles](deployment.md#android-container-profiles). |
| `REDROID_BOOT_TIMEOUT_SECONDS`               | `300`                         | `1` to `3600`                                   | How long to wait for Android to boot.                                                                             |
| `REDROID_ADB_TIMEOUT_SECONDS`                | `120`                         | `1` to `3600`                                   | How long to wait for ADB after boot.                                                                              |
| `REDROID_PROVISIONING_STALE_TIMEOUT_SECONDS` | `600`                         | `1` to `86400`                                  | How long setting up a device may take before the next start begins again.                                         |
| `REDROID_COLLECT_BOOT_EVENTS`                | `false`                       | `true`, `false`                                 | Record detailed Android boot events for troubleshooting.                                                          |
| `REDROID_DEVICES`                            | empty                         | `host:container[:permissions]`, comma-separated | Host devices mapped into every Android container. A device fails to start if one is missing.                      |
| `REDROID_OPTIONAL_DEVICES`                   | `/dev/ashmem:/dev/ashmem:rwm` | Same as `REDROID_DEVICES`                       | Host devices mapped only when present. Setting it replaces the default.                                           |
| `CONTAINER_SECURITY_OPTS`                    | empty                         | Security options, comma-separated               | Security options for Android containers, such as `label=disable` on SELinux hosts.                                |
| `REDROID_CGROUPNS_MODE`                      | `private`                     | `private`, `host`                               | **UI.** Cgroup namespace of Android containers. CPU and memory limits need `private`.                             |

### Virtual machines

The `LIBVIRT_*` variables are for [the libvirt of the Rebroid host](deployment.md#use-the-libvirt-of-the-rebroid-host).
The `VM_CONSOLE_*` limits count **Console**, **RDP** and the connections of a machine together.

| Variable                      | Default                                                              | Values                                           | Description                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `LIBVIRT_LOCAL_HOST_ENABLED`  | `false`                                                              | `true`, `false`                                  | Manage the libvirt of the machine Rebroid runs on.                                                                    |
| `LIBVIRT_SOCKET_DIR`          | `/var/run/libvirt`                                                   | Absolute path in the container                   | Directory of its libvirt socket.                                                                                      |
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu` while `LIBVIRT_LOCAL_HOST_ENABLED` is `true` | Absolute paths in the container, comma-separated | Directories of its machines' VNC sockets.                                                                             |
| `VM_CONSOLE_VIDEO`            | `auto`                                                               | `auto`, `software`, `off`, or a device such as `/dev/dri/renderD129` | What encodes the [consoles](deployment.md#smooth-consoles) of this host's machines as video. `auto` takes the first GPU in the container, or the CPU. `software` always takes the CPU. |
| `VM_CONSOLE_MAX_PER_VM`       | `4`                                                                  | `1` to `1000`                                    | Consoles open at once on one machine.                                                                                 |
| `VM_CONSOLE_MAX_PER_USER`     | `4`                                                                  | `1` to `1000`                                    | Consoles one account has open at once.                                                                                |
| `VM_CONSOLE_MAX_SESSIONS`     | `64`                                                                 | `1` to `10000`                                   | Consoles open at once in total.                                                                                       |
| `VM_CONSOLE_IDLE_MINUTES`     | no limit                                                             | `1` to `10080`                                   | Closes a console after this many minutes without input.                                                               |
| `VM_CONSOLE_MAX_HOURS`        | no limit                                                             | `1` to `596`                                     | Closes a console after this many hours, even in use.                                                                  |
| `VM_CONSOLE_MAX_AUTOMATION`   | `32`                                                                 | `1` to `1000`                                    | Virtual machines whose screen workflows can use at once.                                                              |
| `VM_CONSOLE_KEY_PACING_MS`    | `10`                                                                 | `0` to `1000`                                    | Pause between the keys a workflow types.                                                                              |
| `VM_ORPHAN_GRACE_DAYS`        | `30`                                                                 | `1` to `3650`                                    | Days Rebroid keeps the owner, name, tags and note of a machine that is gone from its host, or whose host was removed. |

### Containers

Limits of [containers](user-guide.md#containers), which run on the machine Rebroid runs on.

| Variable                            | Default         | Values                                                   | Description                                                                                                                                                            |
| ----------------------------------- | --------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CONTAINER_WORKSPACE_MAX_PER_USER`  | `10`            | `1` to `4096`                                            | Containers one account can have, running or not.                                                                                                                       |
| `CONTAINER_WORKSPACE_MAX_OPEN`      | `3`             | `1` to `1000`                                            | Containers of one account that run at once.                                                                                                                            |
| `CONTAINER_WORKSPACE_MAX_CPUS`      | `4`             | `1` to `1024`                                            | CPU cores the running containers of one account share.                                                                                                                 |
| `CONTAINER_WORKSPACE_MAX_MEMORY_MB` | `8192`          | `512` to `16777216`                                      | Memory the running containers of one account share, in MB.                                                                                                             |
| `CONTAINER_WORKSPACE_IDLE_MINUTES`  | `60`            | `0` to `10080`                                           | Stops a container after this many minutes without a viewer or a workflow, unless its workspace has its own time, and closes a screen that gets no input for that long. `0` is never. |
| `CONTAINER_WORKSPACE_ALLOW_LAN`     | `false`         | `true`, `false`                                          | Lets containers with direct internet access reach `10.0.0.0/8`, `172.16.0.0/12` and `192.168.0.0/16`, and start without `firewall-agent`. Only on this server, not on those of agents.                            |
| `CONTAINER_WORKSPACE_SUBNETS`       | `10.213.0.0/16` | Private IPv4 ranges from `/16` to `/24`, comma-separated | Addresses for the networks of containers, 16 for each, on every server that runs them. Nothing else in your network may use them. `stream-relay` reads it too and connects only to these addresses.    |

### Container engine

| Variable                                | Default   | Values            | Description                                                             |
| --------------------------------------- | --------- | ----------------- | ----------------------------------------------------------------------- |
| `MAX_CONCURRENT_LIFECYCLE_JOBS`         | `4`       | `1` to `32`       | Devices that can start, stop or provision at once.                      |
| `DOCKER_REQUEST_TIMEOUT_MS`             | `60000`   | `1` to `300000`   | Timeout of a single engine request.                                     |
| `DOCKER_MAX_CONCURRENT_READS`           | `8`       | `1` to `64`       | **UI.** Engine reads at once.                                           |
| `DOCKER_MAX_CONCURRENT_LONG_OPERATIONS` | `4`       | `1` to `32`       | **UI.** Long engine operations at once, such as image pulls and builds. |
| `DOCKER_LONG_OPERATION_TIMEOUT_MS`      | `1800000` | `1` to `86400000` | **UI.** Timeout of a long engine operation.                             |
| `DOCKER_SLOW_REQUEST_WARNING_MS`        | `5000`    | `1` to `300000`   | **UI.** Log a warning for engine requests slower than this.             |
| `DOCKER_STOPPING_STALE_TIMEOUT_SECONDS` | `60`      | `1` to `86400`    | How long a device may stay in stopping before it is considered stuck.   |

Device networks have no IPv6 and come from the engine's default address pools.
If the pools hand out subnets smaller than /29, devices cannot use an [egress gateway](egress-gateways.md).

### Disk space

| Variable                | Default                                      | Values         | Description                                                                                   |
| ----------------------- | -------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `HOST_DISK_MIN_FREE_GB` | the smaller of 10 GB and 5% of the disk size | `0` to `10000` | **UI.** Free space in GB that new work needs on the disk of Rebroid's data. `0` turns it off. |

With less free space, Rebroid refuses to create, start, restart or recreate Android devices and containers, to pull and build images on its own host, to upload APKs and to make a backup on the same disk.
It never refuses to stop, delete, clean up or restore, and running machines go on.
**Administration → System → Health** and the overview warn below twice this value.
Under **Administration → System → Storage** you can change it, and what you save there replaces the variable.
Virtual machines are not covered.

Rebroid measures the disk of its `orchestrator-data` volume, which is normally the engine's own.
When the engine keeps its data on another disk, mount an empty folder of that disk read-only at `/var/lib/docker` in `rebroid` to have both measured.

### Where data is kept

**Administration → System → Storage** shows where Rebroid keeps its files on the server, how much space they take and how full the disk is.
It also adds up the volumes of devices, workspaces and other containers.

| What                                                   | Volume                 | Folder in `rebroid`     |
| ------------------------------------------------------ | ---------------------- | ----------------------- |
| Settings, devices, workflows, run history              | `orchestrator-data`    | `/app/data`             |
| Accounts, sessions, audit log                          | `web-data`             | `/app/web-data`         |
| Uploaded APKs, files of image builds                   | `orchestrator-uploads` | `/app/uploads`          |
| Backups                                                | `backups`              | `/app/backups`          |
| The [keyring](#keyring)                                | `orchestrator-keys`    | `/app/workflow-secrets` |
| Profiles of Android devices, saved files of workspaces | one volume for each    |                         |

Disks of virtual machines stay on their hosts, under **Administration → Virtual machines → Storage**.

APKs and backups take the most space, and you can move both to another disk:

1. Stop Rebroid with `docker compose down`.
   Do not add `-v`, which deletes the volumes.
2. Copy the files.
   The name of the volume begins with the name of the Compose project, and the page shows it as part of the path:

   ```bash
   sudo cp -a /var/lib/docker/volumes/rebroid_orchestrator-uploads/_data/. /srv/rebroid-uploads/
   ```

3. Mount the folder, for example in `compose.override.yaml`:

   ```yaml
   services:
     rebroid:
       volumes:
         - /srv/rebroid-uploads:/app/uploads
   ```

4. Start Rebroid with `docker compose up -d` and check the new path on the page.
   Then you can remove the old volume.

The data of devices and containers is in the folder of the container engine, together with its images.
To move it, change `data-root` as the [Docker documentation](https://docs.docker.com/engine/daemon/#daemon-data-directory) describes.

### Resource history

| Variable                 | Default | Values      | Description                                                                                                                          |
| ------------------------ | ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `METRICS_RETENTION_DAYS` | `7`     | `1` to `90` | Days that the measurements of Rebroid's own host, its containers and its virtual machines are kept for, until an administrator saves **System → Metrics**. |

The host, every running container and every running virtual machine are measured every 30 seconds, and every measurement is kept until it is too old.
The history is in Rebroid's database, so [backups](operations.md#backups) include it: about 4 MB for the host, 2 MB for each container and 1 MB for each virtual machine at the default.

Every other host keeps its own history, with [the agent's own setting](#host-agent).

### Network policy

Applies to devices set to **Approved destinations only** or **Internet only**, which need `firewall-agent`.
[Containers](#containers) have rules of their own.

| Variable                                    | Default             | Values                                                                        | Description                                                                |
| ------------------------------------------- | ------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `NETWORK_POLICY_DEFAULT_ALLOW_DESTINATIONS` | `API_IP,GATEWAY_IP` | `API_IP`, `GATEWAY_IP`, `INTERNET`, IPv4 addresses and CIDRs, comma-separated | Destinations every restricted device can always reach.                     |
| `NETWORK_POLICY_API_HOST`                   | empty               | Host name or IPv4 address                                                     | An extra address counted as `API_IP`, resolved when the policy is applied. |
| `NETWORK_POLICY_API_CIDRS`                  | empty               | IPv4 CIDRs, comma-separated                                                   | Extra networks counted as `API_IP`.                                        |
| `FIREWALL_POLICY_BOOTSTRAP`                 | `true`              | `true`, `false`                                                               | Apply the stored device policies when Rebroid starts.                      |

### OCR

How Rebroid uses `ocr-sidecar`.

| Variable                  | Default | Values                             | Description                                                                                                                  |
| ------------------------- | ------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `OCR_LANGUAGE`            | `en`    | Language code, up to 16 characters | **UI.** Language of the OCR models. `ocr-sidecar` reads only the variable, so a language saved in the console must match it. |
| `OCR_TIMEOUT_MS`          | `15000` | `100` to `120000`                  | **UI.** Timeout of one OCR request.                                                                                          |
| `OCR_MIN_CONFIDENCE`      | `0.4`   | `0` to `1`                         | **UI.** Text recognized with lower confidence is ignored.                                                                    |
| `OCR_MAX_IMAGE_DIMENSION` | `1600`  | `320` to `4096`                    | **UI.** Screenshots are scaled down to this many pixels at most. For `ocr-sidecar`, the variable is the upper limit.         |

### Backups

| Variable                | Default                                | Values                | Description                                                                                                                            |
| ----------------------- | -------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUPS_DIR`           | `/app/backups`                         | Path in the container | Where backups are kept. To use another disk, mount a host directory at the default path instead. See [Backups](operations.md#backups). |
| `EXTERNAL_ADB_KEYS_DIR` | `/app/external-adb-keys`, if it exists | Path in the container | ADB key of `external-adb`, which every backup includes and a restore puts back. Compose mounts its volume here.                                                   |
| `BACKUP_HELPER_IMAGE`   | the image of the `rebroid` container   | Image reference       | Image that measures volume sizes on this server and restores the device data of older backups. It needs `du`, GNU `tar` and `zstd`.                              |

### Optional services

`compose.yaml` itself sets one variable for each [optional service](deployment.md#components).
Delete the variable together with the service.

| Variable                    | Service           | Value in `compose.yaml`            |
| --------------------------- | ----------------- | ---------------------------------- |
| `DISPLAY_SIDECAR_EDGE_HOST` | `display-sidecar` | `display-sidecar.rebroid.internal` |
| `STREAM_RELAY_SOCKET`       | `stream-relay`    | `/run/rebroid-stream/relay.sock`   |
| `FIREWALL_AGENT_SOCKET`     | `firewall-agent`  | `/run/rebroid-firewall/agent.sock` |
| `EXTERNAL_ADB_BROKER_URL`   | `external-adb`    | `http://external-adb:8000`         |
| `OCR_SIDECAR_BASE_URL`      | `ocr-sidecar`     | `http://ocr-sidecar:8100`          |

## `firewall-agent`

| Variable           | Default | Values                                                   | Description                                                                          |
| ------------------ | ------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `FIREWALL_ADAPTER` | `auto`  | `auto`, `docker-iptables`, `podman-iptables`, `nftables` | Host firewall backend. `auto` picks one from what the host has; set it to force one. |

## `stream-relay`

Reads `REBROID_LOG_LEVEL` and `CONTAINER_WORKSPACE_SUBNETS`.

## `host-agent`

The agent runs on [another host](deployment.md#add-a-host-with-an-agent) and does not read `deploy/.env`.
Set its variables where you start it: as `-e` options of `docker run`, or under `environment` in its Compose file.

| Variable                      | Default                  | Values                                           | Description                                                                                                                             |
| ----------------------------- | ------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `REBROID_AGENT_TOKEN`         | none                     | Token from the command Rebroid shows             | Connects the agent the first time. After that it uses its own key from the state directory.                                             |
| `REBROID_AGENT_STATE_DIR`     | `/var/lib/rebroid-agent` | Absolute path in the container                   | Where the agent keeps its key, its certificate and the history of resources.                                                            |
| `LIBVIRT_SOCKET_DIR`          | `/var/run/libvirt`       | Absolute path in the container                   | Directory of the host's libvirt socket.                                                                                                 |
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu`  | Absolute paths in the container, comma-separated | Directories of the VNC sockets of the host's machines.                                                                                  |
| `VM_CONSOLE_VIDEO`            | `auto`                   | `auto`, `software`, `off`, or a device such as `/dev/dri/renderD129` | What encodes the [consoles](deployment.md#smooth-consoles) of the host's machines as video. `auto` takes the first GPU in the container, or the CPU. `software` always takes the CPU. |
| `DOCKER_SOCKET_PATH`          | `/var/run/docker.sock`   | Absolute path in the container                   | The host's Docker socket. Without it, the agent manages only virtual machines.                                                          |
| `METRICS_RETENTION_DAYS`      | `7`                      | `1` to `90`                                      | Days that the measurements of the host, its containers and its virtual machines are kept for, on the host, until an administrator saves **System → Metrics**. |
| `REBROID_LOG_LEVEL`           | `info`                   | `error`, `warn`, `info`, `debug`                 | Log level of the agent.                                                                                                                 |

## `display-sidecar` and `external-adb`

`display-sidecar` streams virtual devices.
`external-adb` runs the same image for phones and VMs, so these apply to both.

| Variable                               | Default                          | Values                                         | Description                                                                                                                                                                     |
| -------------------------------------- | -------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DISPLAY_WEBRTC_ICE_HOST`              | the host name the browser opened | IP address or host name                        | Address browsers use for WebRTC video. Set it when that is not the address of the console, such as behind a CDN, or when the containers cannot resolve the name of the console. |
| `DISPLAY_WEBRTC_STUN_URLS`             | empty                            | STUN URLs, comma-separated                     | STUN servers these services ask for their own public address. Browsers do not use them.                                                                                         |
| `DISPLAY_SESSION_MAX_ACTIVE`           | `64`                             | `1` to `10000`                                 | Viewer sessions open at once.                                                                                                                                                   |
| `DISPLAY_SESSION_TTL_SECONDS`          | `900`                            | `1` to `86400`                                 | Viewer session lifetime between renewals.                                                                                                                                       |
| `DISPLAY_SESSION_MAX_LIFETIME_SECONDS` | no limit                         | `1` to `604800`                                | Ends every viewer session after this time, even in use.                                                                                                                         |
| `SCRCPY_VIDEO_ENCODER`                 | Android's default                | Encoder name, such as `c2.android.avc.encoder` | Video encoder to request, for devices whose default encoder is broken.                                                                                                          |

Only `external-adb` reads these.
It also reads `EXTERNAL_ADB_TCP_ENDPOINTS` from [Devices](#devices).

| Variable                        | Default | Values                                         | Description                                                                                                                                       |
| ------------------------------- | ------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXTERNAL_ADB_USB_PORTS`        | empty   | USB port paths, comma-separated, such as `1-2` | With `compose.usb.yaml`: host USB ports phones may use, as `adb devices -l` reports them. Empty turns USB off.                                    |
| `EXTERNAL_ADB_DEVICE_INTERFACE` | empty   | Interface name in the container                | Network interface that leads straight to the network of your devices. Without it, addresses on the networks of `external-adb` itself are refused. |

## `ocr-sidecar`

Also reads `REBROID_LOG_LEVEL` and, from [OCR](#ocr), `OCR_LANGUAGE`, `OCR_MIN_CONFIDENCE` and `OCR_MAX_IMAGE_DIMENSION`.

| Variable                      | Default    | Values               | Description                                           |
| ----------------------------- | ---------- | -------------------- | ----------------------------------------------------- |
| `OCR_INFERENCE_CONCURRENCY`   | `1`        | `1` to `8`           | Images recognized at once. Each one uses more memory. |
| `OCR_REQUEST_CONCURRENCY`     | `2`        | `1` to `8`           | Requests accepted at once.                            |
| `OCR_REQUEST_READ_TIMEOUT_MS` | `5000`     | `100` to `60000`     | Timeout for receiving a request.                      |
| `OCR_MAX_PIXELS`              | `16000000` | `1024` to `64000000` | Largest image accepted, in pixels.                    |
| `OCR_MAX_ENCODED_BYTES`       | `33554432` | `1024` to `67108864` | Largest uploaded image accepted, in bytes.            |
| `OCR_MAX_DECODED_BYTES`       | `25165824` | `1024` to `50331648` | Largest decoded image accepted, in bytes.             |

## Default language

Not a variable: set it under **Administration → Security → Account policy → Default language**.
It applies to new accounts and to pages such as sign-in.
Existing accounts keep their language.

## Generated secrets

Do not set these yourself.
On first start Rebroid writes the secrets its services share to the `shared-secrets` volume, the [keyring](#keyring) to `orchestrator-keys`, and the session secret and MFA key of the console to `web-data`.
Back these volumes up together, or use Rebroid's [backups](operations.md#backups).
To replace keys, see [Keyring](operations.md#keyring) and [External ADB key rotation](operations.md#external-adb-key-rotation).

### Keyring

The keyring encrypts secret workflow inputs, webhook URLs, the keys for virtual machine hosts, the API keys of AI providers, the addresses that [alerts](operations.md#alerts) are sent to, the environment variables of [workspaces](user-guide.md#workspaces) and the sign-ins saved for [remote desktops](user-guide.md#remote-desktops).
Rebroid creates it at `/app/workflow-secrets/input-keys`.

To use a file of your own, write one or more keys of 64 hex digits to it, separated by commas.
If Rebroid already has data, start with the keys from its current file.
Mount yours in `deploy/compose.override.yaml`:

```yaml
services:
  rebroid:
    volumes:
      - /srv/rebroid/keyring:/run/rebroid-keyring:ro
```

Then name it in `deploy/.env`:

```bash
WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE=/run/rebroid-keyring
```

A [restore](operations.md#restore-a-backup) never changes your file.

The keys are read only from a file.
Rebroid does not start while `WORKFLOW_INPUT_ENCRYPTION_KEYS` is set.
