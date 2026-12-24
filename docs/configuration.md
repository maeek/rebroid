# Configuration

Rebroid runs without configuration: secrets, the TLS certificate and the first administrator password are generated on first start. Day-to-day settings such as the default Android image, inactivity timeout, OCR, AI providers and maintenance schedules are edited in the console under **Administration**.

This page lists the environment variables for everything else.

## Setting variables

Put variables in `deploy/.env`, one `NAME=value` per line, and apply them from the `deploy` directory:

```bash
cp .env.example .env    # once
docker compose up -d
```

All variables go in `deploy/.env`, whichever service uses them. The `rebroid` service reads the whole file. The other services receive only the variables listed in their sections below, so passwords and keys in `.env` stay in `rebroid`. A variable read by several services, such as `OCR_LANGUAGE`, applies to all of them. Compose reads the same file for the ports and files it uses.

For other changes, such as joining a proxy's network or removing a published port, create `deploy/compose.override.yaml`. Compose loads it automatically unless `COMPOSE_FILE` is set; then add it to that list.

In the tables:

- **UI** marks the initial default of a console setting. Once the setting is saved in the console, the saved value wins and later changes to the variable are ignored.
- Ranges are inclusive. A service refuses to start when a value is out of range.

## Compose and host

Read by Compose, not by the containers.

| Variable                           | Default                                                  | Values                           | Description                                                                                                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPOSE_FILE`                     | `compose.yaml`, and `compose.override.yaml` if it exists | File names separated by `:`      | Compose files to run, such as `compose.yaml:compose.proxy.yaml:compose.usb.yaml`.                                                                                                                                                                                             |
| `REBROID_IMAGE_TAG`                | `latest`                                                 | Release tag, such as `v1.0.0`    | Release whose images Compose pulls and runs. Set it to the release you checked out.                                                                                                                                                                                           |
| `REBROID_LOG_LEVEL`                | `warn`                                                   | `error`, `warn`, `info`, `debug` | Log level services start with. **UI** under **Administration → System → Logs** overrides it for the orchestrator, web console, display service and external devices broker, each on its own. `stream-relay` always uses this value. nginx logs every request only at `debug`. |
| `REBROID_HTTPS_PORT`               | `3443`                                                   | Port                             | Host port of the HTTPS console, also for host agents.                                                                                                                                                                                                                         |
| `REBROID_STREAM_PORT`              | `3444`                                                   | Port                             | Host port of [container screens](deployment.md#the-second-address). Browsers use it unless `REBROID_STREAM_HOST` is set.                                                                                                                                                      |
| `CONTAINER_ENGINE_SOCKET`          | `/var/run/docker.sock`                                   | Host path                        | Socket of the rootful container engine, such as `/run/podman/podman.sock`.                                                                                                                                                                                                    |
| `DISPLAY_WEBRTC_UDP_PORT`          | `40000`                                                  | Port                             | UDP port for virtual device video, on the host and in `display-sidecar`.                                                                                                                                                                                                      |
| `EXTERNAL_DISPLAY_WEBRTC_UDP_PORT` | `40002`                                                  | Port                             | UDP port for external device video, on the host and in `external-adb`.                                                                                                                                                                                                        |
| `REBROID_PROXY_BIND_ADDRESS`       | `127.0.0.1`                                              | Host IP                          | With `compose.proxy.yaml`: interface both HTTPS ports are published on.                                                                                                                                                                                                       |
| `REBROID_WEBRTC_BIND_ADDRESS`      | `127.0.0.1`                                              | Host IP                          | With `compose.proxy.yaml`: interface the WebRTC UDP ports are published on.                                                                                                                                                                                                   |
| `EXTERNAL_ADB_USB_GID`             | `1000`                                                   | Numeric group ID                 | With `compose.usb.yaml`: group that can read and write the Android USB device nodes.                                                                                                                                                                                          |
| `EXTERNAL_ADB_USB_SOURCE`          | `/dev/bus/usb`                                           | Host path                        | With `compose.usb.yaml`: host USB device directory.                                                                                                                                                                                                                           |

The image archive and reset scripts read `CONTAINER_ENGINE` from your shell: `docker`, `podman` or a path to either. By default they use `docker`, or `podman` when Docker is missing.

## `rebroid`

The orchestrator, the web console and nginx.

### Access

| Variable                  | Default   | Values                                                 | Description                                                                                                                                                                                                                                                                                                           |
| ------------------------- | --------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REBROID_TLS_HOSTS`       | empty     | Host names and IPs, comma-separated                    | Names browsers use to open Rebroid, besides `localhost` and `127.0.0.1`. The generated certificate covers them, and requests for other names are refused with `421`. A change regenerates the certificate.                                                                                                            |
| `REBROID_STREAM_HOST`     | empty     | One host name or IPv4 address, optionally with `:port` | Host name that shows [container screens](deployment.md#the-second-address), instead of `REBROID_STREAM_PORT`. It must not be `localhost`, `127.0.0.1` or in `REBROID_TLS_HOSTS`. Without a port, browsers use the port of the console. The generated certificate covers it, and a change regenerates the certificate. |
| `REBROID_TRUSTED_PROXIES` | empty     | IPs and CIDRs, comma-separated                         | Reverse proxies allowed to set `X-Forwarded-For`. See [Client addresses](deployment.md#client-addresses).                                                                                                                                                                                                             |
| `REBROID_TLS_CERT_DAYS`   | `825`     | Days                                                   | Validity of a newly generated certificate.                                                                                                                                                                                                                                                                            |
| `INITIAL_ADMIN_PASSWORD`  | generated | Text                                                   | Password for `admin` when the account database is first created. Remove it after the first start.                                                                                                                                                                                                                     |
| `TZ`                      | `UTC`     | IANA time zone, such as `Europe/Warsaw`                | Time zone of the services and of the Android devices they start.                                                                                                                                                                                                                                                      |

### Devices

| Variable                             | Default                                                                  | Values                                                       | Description                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `CONTAINER_IMAGE`                    | `redroid/redroid:14.0.0-latest`                                          | Image reference                                              | **UI.** Android image for new virtual devices.                                                                                    |
| `DEFAULT_INACTIVITY_TIMEOUT_SECONDS` | `900`                                                                    | `-1` to `86400`                                              | **UI.** Stop idle devices after this many seconds. `-1` never stops them.                                                         |
| `MAX_APK_UPLOAD_SIZE_MB`             | `100`                                                                    | `1` to `512`                                                 | **UI.** Largest APK accepted.                                                                                                     |
| `EXTERNAL_ADB_TCP_ENDPOINTS`         | empty                                                                    | `IP:port` entries and IPv4 CIDRs, comma-separated, up to 128 | **UI.** Network addresses external devices may be connected from. Also read by `external-adb`.                                    |
| `GAPPS_PATCHER_IMAGE`                | `localhost/rebroid/gapps-patcher:local`                                  | Image reference                                              | Worker image for [Google Play images](operations.md#google-play-images). Built from the bundled source on first use when missing. |
| `EGRESS_ADAPTER_IMAGE`               | `ghcr.io/maeek/rebroid/egress-adapter` with the release tag, or `latest` | Image reference                                              | Adapter image for egress gateways. Pulled when the first gateway starts if it is not on the host.                                 |
| `EGRESS_EXIT_IP_URL`                 | `https://ipinfo.io/json`                                                 | HTTP or HTTPS URL                                            | Asked for a gateway's exit IP and country, only when an admin tests it.                                                           |

### Android runtime

| Variable                                     | Default                       | Values                                          | Description                                                                                                                                                                       |
| -------------------------------------------- | ----------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REDROID_CONTAINER_PROFILE`                  | `privileged`                  | `privileged`, `restricted`, `hardened`          | How Android containers start until an administrator saves **Container security** in Android defaults; see [Android container profiles](deployment.md#android-container-profiles). |
| `REDROID_BOOT_TIMEOUT_SECONDS`               | `300`                         | `1` to `3600`                                   | How long to wait for Android to boot.                                                                                                                                             |
| `REDROID_ADB_TIMEOUT_SECONDS`                | `120`                         | `1` to `3600`                                   | How long to wait for ADB after boot.                                                                                                                                              |
| `REDROID_PROVISIONING_STALE_TIMEOUT_SECONDS` | `600`                         | `1` to `86400`                                  | How long a device may stay in provisioning before it is considered stuck.                                                                                                         |
| `REDROID_COLLECT_BOOT_EVENTS`                | `false`                       | `true`, `false`                                 | Record detailed Android boot events for troubleshooting.                                                                                                                          |
| `REDROID_DEVICES`                            | empty                         | `host:container[:permissions]`, comma-separated | Host devices mapped into every Android container. A device fails to start if one is missing.                                                                                      |
| `REDROID_OPTIONAL_DEVICES`                   | `/dev/ashmem:/dev/ashmem:rwm` | Same as `REDROID_DEVICES`                       | Host devices mapped only when present. Setting it replaces the default.                                                                                                           |
| `CONTAINER_SECURITY_OPTS`                    | empty                         | Security options, comma-separated               | Security options for Android containers, such as `label=disable` on SELinux hosts.                                                                                                |
| `REDROID_CGROUPNS_MODE`                      | `private`                     | `private`, `host`                               | Cgroup namespace of Android containers until an administrator saves **Container security** in Android defaults. Keep `private` when using CPU or memory limits.                   |

### Virtual machines

| Variable                      | Default                                                              | Values                                           | Description                                                                      |
| ----------------------------- | -------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- |
| `LIBVIRT_LOCAL_HOST_ENABLED`  | `false`                                                              | `true`, `false`                                  | Manage the libvirt of the machine Rebroid runs on, through its socket directory. |
| `LIBVIRT_SOCKET_DIR`          | `/var/run/libvirt`                                                   | Absolute path in the container                   | Directory of the libvirt socket of the local host.                               |
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu` while `LIBVIRT_LOCAL_HOST_ENABLED` is `true` | Absolute paths in the container, comma-separated | Directories in which the VNC sockets of the local host's machines are.           |

### Containers

Limits of [containers](user-guide.md#containers), which run on the machine Rebroid runs on.

| Variable                            | Default         | Values                                                   | Description                                                                                                                             |
| ----------------------------------- | --------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `CONTAINER_WORKSPACE_MAX_PER_USER`  | `10`            | `1` to `4096`                                            | Containers one account can have, running or not.                                                                                        |
| `CONTAINER_WORKSPACE_MAX_OPEN`      | `3`             | `1` to `1000`                                            | Containers of one account that run at once.                                                                                             |
| `CONTAINER_WORKSPACE_MAX_CPUS`      | `4`             | `1` to `1024`                                            | CPU cores the running containers of one account share.                                                                                  |
| `CONTAINER_WORKSPACE_MAX_MEMORY_MB` | `8192`          | `512` to `16777216`                                      | Memory the running containers of one account share, in MB.                                                                              |
| `CONTAINER_WORKSPACE_IDLE_MINUTES`  | `60`            | `0` to `10080`                                           | Minutes without a viewer after which a container stops. Also ends a screen that gets no input for that long. `0` turns both off.        |
| `CONTAINER_WORKSPACE_ALLOW_LAN`     | `false`         | `true`, `false`                                          | Lets containers reach `10.0.0.0/8`, `172.16.0.0/12` and `192.168.0.0/16`, and start without `firewall-agent`.                           |
| `CONTAINER_WORKSPACE_SUBNETS`       | `10.213.0.0/16` | Private IPv4 ranges from `/16` to `/24`, comma-separated | Addresses for the networks of containers, 16 for each. Use a range that nothing else in your network uses. Also read by `stream-relay`. |

### Container engine

| Variable                                | Default   | Values              | Description                                                             |
| --------------------------------------- | --------- | ------------------- | ----------------------------------------------------------------------- |
| `MAX_CONCURRENT_LIFECYCLE_JOBS`         | `4`       | `1` to `32`         | Devices that can start, stop or provision at once.                      |
| `DOCKER_REQUEST_TIMEOUT_MS`             | `60000`   | `1` to `300000`     | Timeout of a single engine request.                                     |
| `DOCKER_MAX_CONCURRENT_READS`           | `8`       | `1` to `64`         | **UI.** Engine read requests in flight at once.                         |
| `DOCKER_MAX_CONCURRENT_LONG_OPERATIONS` | `4`       | `1` to `16`         | **UI.** Long engine operations, such as image pulls, in flight at once. |
| `DOCKER_LONG_OPERATION_TIMEOUT_MS`      | `1800000` | `1000` to `3600000` | **UI.** Timeout of a long engine operation.                             |
| `DOCKER_SLOW_REQUEST_WARNING_MS`        | `5000`    | `100` to `300000`   | **UI.** Log a warning for engine requests slower than this.             |
| `DOCKER_STOPPING_STALE_TIMEOUT_SECONDS` | `60`      | `1` to `86400`      | How long a device may stay in stopping before it is considered stuck.   |

Rebroid creates each device's network with IPv6 off, from the engine's default address pools. A device gets a fixed address when the pools hand out subnets of /29 or larger; with smaller subnets it gets a dynamic address and can't use an [egress gateway](egress-gateways.md).

### Network policy

Applies to devices set to **Approved destinations only** or **Internet only**, which need `firewall-agent`. [Containers](#containers) have rules of their own.

| Variable                                    | Default             | Values                                                                        | Description                                                                |
| ------------------------------------------- | ------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `NETWORK_POLICY_DEFAULT_ALLOW_DESTINATIONS` | `API_IP,GATEWAY_IP` | `API_IP`, `GATEWAY_IP`, `INTERNET`, IPv4 addresses and CIDRs, comma-separated | Destinations every restricted device can always reach.                     |
| `NETWORK_POLICY_API_HOST`                   | empty               | Host name or IPv4 address                                                     | An extra address counted as `API_IP`, resolved when the policy is applied. |
| `NETWORK_POLICY_API_CIDRS`                  | empty               | IPv4 CIDRs, comma-separated                                                   | Extra networks counted as `API_IP`.                                        |
| `FIREWALL_POLICY_BOOTSTRAP`                 | `true`              | `true`, `false`                                                               | Apply the stored device policies when Rebroid starts.                      |

### OCR

How Rebroid calls `ocr-sidecar`. `OCR_LANGUAGE` and `OCR_MAX_IMAGE_DIMENSION` are also read by `ocr-sidecar`.

| Variable                  | Default | Values            | Description                                                      |
| ------------------------- | ------- | ----------------- | ---------------------------------------------------------------- |
| `OCR_LANGUAGE`            | `en`    | Language code     | **UI.** Language of the OCR models.                              |
| `OCR_TIMEOUT_MS`          | `15000` | `100` to `120000` | **UI.** Timeout of one OCR request.                              |
| `OCR_MIN_CONFIDENCE`      | `0.4`   | `0` to `1`        | **UI.** Text recognized with lower confidence is ignored.        |
| `OCR_MAX_IMAGE_DIMENSION` | `1600`  | `320` to `4096`   | **UI.** Screenshots are scaled down to this many pixels at most. |

### Backups

| Variable                | Default                                | Values                | Description                                                                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUPS_DIR`           | `/app/backups`                         | Path in the container | Where backups are written and restored from. Compose mounts the `backups` volume here. To use another disk, mount a host directory at this path instead. See [Backups](operations.md#backups).                                                                      |
| `EXTERNAL_ADB_KEYS_DIR` | `/app/external-adb-keys`, if it exists | Path in the container | The broker's ADB key, which backups can include and a restore puts back. Compose mounts the `external-adb-keys` volume here. Without it, the key can't be backed up.                                                                                                |
| `BACKUP_HELPER_IMAGE`   | the image of the `rebroid` container   | Image reference       | Image of the short-lived containers that copy device data into and out of backups and measure volume sizes. It needs `du`, GNU `tar` and `zstd`. Set it when the orchestrator runs outside a container, or backups of device data and volume sizes are unavailable. |

### Optional services

`compose.yaml` connects each [optional service](deployment.md#components) with one variable. Delete the variable together with the service.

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

| Variable                      | Default         | Values                        | Description                                                                   |
| ----------------------------- | --------------- | ----------------------------- | ----------------------------------------------------------------------------- |
| `CONTAINER_WORKSPACE_SUBNETS` | `10.213.0.0/16` | See [Containers](#containers) | Shared with `rebroid`. The relay connects to containers only in these ranges. |

## `host-agent`

The agent runs on another libvirt host. It does not read `deploy/.env`: its variables are `-e` options of the command that starts it.

| Variable                      | Default                  | Values                                           | Description                                                                                |
| ----------------------------- | ------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `REBROID_AGENT_TOKEN`         | none                     | Token from the enrolment command                 | Enrols the agent. Used once, then the agent keeps its own key in the state directory.      |
| `REBROID_AGENT_STATE_DIR`     | `/var/lib/rebroid-agent` | Absolute path in the container                   | Where the agent keeps its key and certificate.                                             |
| `LIBVIRT_SOCKET_DIR`          | `/var/run/libvirt`       | Absolute path in the container                   | Directory of the host's libvirt socket.                                                    |
| `LIBVIRT_CONSOLE_SOCKET_DIRS` | `/var/lib/libvirt/qemu`  | Absolute paths in the container, comma-separated | Directories in which the VNC sockets of the host's machines are.                           |
| `DOCKER_SOCKET_PATH`          | `/var/run/docker.sock`   | Absolute path in the container                   | The host's Docker socket. Without a socket there, the agent manages only virtual machines. |
| `REBROID_LOG_LEVEL`           | `info`                   | `error`, `warn`, `info`, `debug`                 | Log level of the agent.                                                                    |

## `display-sidecar` and `external-adb`

`display-sidecar` streams virtual devices. `external-adb` runs the same image for phones and VMs, so these apply to both.

| Variable                               | Default                          | Values                                         | Description                                                                                                                                                                                               |
| -------------------------------------- | -------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DISPLAY_WEBRTC_ICE_HOST`              | the host name the browser opened | IP address or host name                        | Address advertised to browsers for WebRTC video. Set it when browsers reach UDP at another address than the console, such as behind a CDN, or when the containers cannot resolve the console's host name. |
| `DISPLAY_WEBRTC_STUN_URLS`             | empty                            | STUN URLs, comma-separated                     | STUN servers offered to browsers.                                                                                                                                                                         |
| `DISPLAY_SESSION_MAX_ACTIVE`           | `64`                             | `1` to `10000`                                 | Viewer sessions open at once.                                                                                                                                                                             |
| `DISPLAY_SESSION_TTL_SECONDS`          | `900`                            | `1` to `86400`                                 | Viewer session lifetime between renewals.                                                                                                                                                                 |
| `DISPLAY_SESSION_MAX_LIFETIME_SECONDS` | empty                            | `1` to `604800`                                | Ends every viewer session after this time, also while it is in use. Empty keeps a session for as long as it is in use and its access is confirmed.                                                        |
| `SCRCPY_VIDEO_ENCODER`                 | Android's default                | Encoder name, such as `c2.android.avc.encoder` | Video encoder to request, for devices whose default encoder is broken.                                                                                                                                    |

`external-adb` only:

| Variable                        | Default | Values                                         | Description                                                                                                                |
| ------------------------------- | ------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `EXTERNAL_ADB_USB_PORTS`        | empty   | USB port paths, comma-separated, such as `1-2` | With `compose.usb.yaml`: host USB ports allowed for enrollment, as `adb devices -l` reports them. Empty turns USB off.     |
| `EXTERNAL_ADB_DEVICE_INTERFACE` | empty   | Interface name inside the container            | Network interface that faces a directly attached device LAN. Without it, the broker refuses addresses on its own networks. |
| `EXTERNAL_ADB_TCP_ENDPOINTS`    | empty   | See [Devices](#devices)                        | Shared with `rebroid`.                                                                                                     |

## `ocr-sidecar`

| Variable                      | Default    | Values               | Description                                           |
| ----------------------------- | ---------- | -------------------- | ----------------------------------------------------- |
| `OCR_LANGUAGE`                | `en`       | Language code        | Language of the OCR models. Shared with `rebroid`.    |
| `OCR_MAX_IMAGE_DIMENSION`     | `1600`     | `320` to `4096`      | Upper limit for the image size Rebroid requests.      |
| `OCR_INFERENCE_CONCURRENCY`   | `1`        | `1` to `8`           | Images recognized at once. Each one uses more memory. |
| `OCR_REQUEST_CONCURRENCY`     | `2`        | `1` to `8`           | Requests accepted at once.                            |
| `OCR_REQUEST_READ_TIMEOUT_MS` | `5000`     | `100` to `60000`     | Timeout for receiving a request.                      |
| `OCR_MAX_PIXELS`              | `16000000` | `1024` to `64000000` | Largest image accepted, in pixels.                    |
| `OCR_MAX_ENCODED_BYTES`       | `33554432` | `1024` to `67108864` | Largest uploaded image accepted, in bytes.            |
| `OCR_MAX_DECODED_BYTES`       | `25165824` | `1024` to `50331648` | Largest decoded image accepted, in bytes.             |

## Default language

The default language is an instance setting, not a variable. An administrator sets it in the console under **Administration → Security → Account policy → Default language**. It applies to new accounts and to signed-out pages such as the sign-in page. Existing accounts keep their own language, and a reset of the account policy keeps the stored default.

## Generated secrets

Do not set these yourself. On first start the orchestrator generates the shared service secret and, when `external-adb` is installed, the broker secret in the `shared-secrets` volume, plus the [keyring](#keyring) in `orchestrator-keys`. Web generates its session secret and MFA key in `web-data`. Back these volumes up together. To rotate keys, see [Keyring](operations.md#keyring) and [External ADB key rotation](operations.md#external-adb-key-rotation).

### Keyring

The keyring encrypts the secrets the orchestrator stores: secret workflow inputs, webhook URLs, the keys for virtual machine hosts and the API keys of AI providers. Rebroid creates it at `/app/workflow-secrets/input-keys`.

To manage the file yourself, write one or more keys of 64 hex digits to it, separated by commas. Mount it in `deploy/compose.override.yaml`:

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

If Rebroid already has data, start your file with the keys it uses now. A [restore](operations.md#restore-a-backup) never changes your file.

The keys are read only from a file. Rebroid does not start while `WORKFLOW_INPUT_ENCRYPTION_KEYS` is set.
