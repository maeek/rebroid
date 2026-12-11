# Configuration

The default stack needs no configuration: internal secrets, the TLS certificate and the first administrator password are generated on first start. Most day-to-day settings, such as the default Android image, inactivity timeout, APK size limit, OCR, AI providers and maintenance schedules, are edited in the console under **Administration → Platform settings**.

Environment variables cover deployment wiring and a few advanced options. They come in two kinds.

## Compose variables

These are read by the Compose files. Export them in your shell or put them in `deploy/.env`, and keep them for every later `docker compose` command.

| Variable                           | Default                | Purpose                                                                                               |
| ---------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `REBROID_HTTPS_PORT`               | `3443`                 | Host port for the HTTPS console.                                                                      |
| `REBROID_TLS_HOSTS`                | `localhost,127.0.0.1`  | Host names and IPs covered by the generated certificate.                                              |
| `REBROID_PUBLIC_HOSTS`             | `REBROID_TLS_HOSTS`    | Host names the edge accepts in the browser's `Host` header. Required by the proxy overlay.            |
| `REBROID_TRUSTED_PROXIES`          | empty                  | Proxy IPs or CIDRs allowed to set `X-Forwarded-For`.                                                  |
| `CONTAINER_ENGINE_SOCKET`          | `/var/run/docker.sock` | Host path of the rootful engine socket.                                                               |
| `DISPLAY_WEBRTC_UDP_PORT`          | `40000`                | UDP port for virtual device video.                                                                    |
| `EXTERNAL_DISPLAY_WEBRTC_UDP_PORT` | `40002`                | UDP port for external device video.                                                                   |
| `DISPLAY_WEBRTC_ICE_HOST`          | automatic              | Address advertised to browsers for WebRTC. Set it when browsers reach the host by another IP or name. |
| `EXTERNAL_ADB_DEVICE_INTERFACE`    | empty                  | Network interface, inside the broker, that faces a device LAN.                                        |

Release overlay (`compose.release.yaml`):

| Variable               | Default                 | Purpose                               |
| ---------------------- | ----------------------- | ------------------------------------- |
| `REBROID_IMAGE_TAG`    | required                | Release tag to run, such as `v0.1.0`. |
| `REBROID_IMAGE_PREFIX` | `ghcr.io/maeek/rebroid` | Registry namespace for the images.    |

Proxy overlay (`compose.proxy.yaml`):

| Variable                      | Default     | Purpose                                          |
| ----------------------------- | ----------- | ------------------------------------------------ |
| `REBROID_PROXY_BIND_ADDRESS`  | `127.0.0.1` | Interface the HTTPS port is published on.        |
| `REBROID_WEBRTC_BIND_ADDRESS` | `127.0.0.1` | Interface the WebRTC UDP ports are published on. |

USB overlay (`compose.usb.yaml`):

| Variable                  | Default        | Purpose                                                                    |
| ------------------------- | -------------- | -------------------------------------------------------------------------- |
| `EXTERNAL_ADB_USB_PORTS`  | empty          | Comma-separated host USB port paths allowed for enrollment, such as `1-2`. |
| `EXTERNAL_ADB_USB_GID`    | `1000`         | Group that can read and write the Android USB device nodes.                |
| `EXTERNAL_ADB_USB_SOURCE` | `/dev/bus/usb` | Host USB device directory.                                                 |

Host scripts (image archives, state reset, tests):

| Variable           | Default                 | Purpose                                                                                               |
| ------------------ | ----------------------- | ----------------------------------------------------------------------------------------------------- |
| `CONTAINER_ENGINE` | `docker`, else `podman` | Engine binary the scripts run. `CONTAINER_ENGINE_BIN` and `PODMAN_BIN` still work but are deprecated. |

## Service variables

Anything else is set on a single service through a Compose override file. Create, for example, `deploy/compose.local.yaml`:

```yaml
services:
  orchestrator:
    environment:
      OCR_LANGUAGE: de
      REDROID_BOOT_TIMEOUT_SECONDS: "600"
```

and add it after the other files:

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.local.yaml up -d
```

Values marked **UI** are only the initial defaults. Once an administrator saves the setting in the console, the saved value wins.

### Orchestrator

The orchestrator manages Android containers, workflows, the firewall policy and settings.

| Variable                                                                                                                                | Default                            | Purpose                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `CONTAINER_IMAGE`                                                                                                                       | `redroid/redroid:14.0.0-latest`    | **UI.** Default Android image for new virtual devices.                                                                           |
| `DEFAULT_INACTIVITY_TIMEOUT_SECONDS`                                                                                                    | `900`                              | **UI.** Stop idle devices after this many seconds. `-1` disables it.                                                             |
| `MAX_APK_UPLOAD_SIZE_MB`                                                                                                                | `100`                              | **UI.** Largest accepted APK, up to `512`.                                                                                       |
| `OCR_LANGUAGE`                                                                                                                          | `en`                               | **UI.** OCR language.                                                                                                            |
| `OCR_TIMEOUT_MS`, `OCR_MIN_CONFIDENCE`, `OCR_MAX_IMAGE_DIMENSION`                                                                       | `15000`, `0.4`, `1600`             | **UI.** OCR request tuning.                                                                                                      |
| `DOCKER_MAX_CONCURRENT_READS`, `DOCKER_MAX_CONCURRENT_LONG_OPERATIONS`, `DOCKER_REQUEST_TIMEOUT_MS`, `DOCKER_LONG_OPERATION_TIMEOUT_MS` | `8`, `4`, `60000`, `1800000`       | **UI.** Container engine concurrency and timeouts.                                                                               |
| `REDROID_BOOT_TIMEOUT_SECONDS`                                                                                                          | `300`                              | How long to wait for Android to boot.                                                                                            |
| `REDROID_ADB_TIMEOUT_SECONDS`                                                                                                           | `120`                              | How long to wait for ADB after boot.                                                                                             |
| `REDROID_DEVICES`                                                                                                                       | empty                              | Extra host devices to map into every Android container (`host:container:perms`, comma-separated). Start fails if one is missing. |
| `REDROID_OPTIONAL_DEVICES`                                                                                                              | `/dev/ashmem:/dev/ashmem:rwm`      | Devices mapped only when present.                                                                                                |
| `CONTAINER_SECURITY_OPTS`                                                                                                               | empty                              | Security options for Android containers, such as `label=disable` on SELinux hosts.                                               |
| `REDROID_CGROUPNS_MODE`                                                                                                                 | `private`                          | Cgroup namespace for Android containers. Keep `private` when using CPU or memory limits.                                         |
| `MAX_CONCURRENT_LIFECYCLE_JOBS`                                                                                                         | `4`                                | Devices that can start, stop or provision at once.                                                                               |
| `DOCKER_RESOURCE_PREFIX`                                                                                                                | `rebroid`                          | Prefix for containers, networks and volumes Rebroid creates. Existing devices keep the prefix they were created with.            |
| `NETWORK_POLICY_DEFAULT_ALLOW_DESTINATIONS`                                                                                             | `API_IP,GATEWAY_IP`                | Destinations every restricted device can always reach.                                                                           |
| `NETWORK_POLICY_API_CIDRS`                                                                                                              | empty                              | Extra CIDRs treated as the Rebroid API for restricted devices.                                                                   |
| `FIREWALL_POLICY_BOOTSTRAP`                                                                                                             | `true`                             | Apply stored firewall policies at startup.                                                                                       |
| `EXTERNAL_ADB_TCP_ENDPOINTS`                                                                                                            | empty                              | Initial TCP allowlist for external devices, used until one is saved in the console.                                              |
| `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`                                                                                                   | `/app/workflow-secrets/input-keys` | Keyring for workflow secrets and webhook URLs. See [Workflow secret keys](operations.md#workflow-secret-keys).                   |
| `GAPPS_PATCHER_IMAGE`                                                                                                                   | local build                        | Image used to build Google Play images. The release overlay sets it.                                                             |
| `REDROID_COLLECT_BOOT_EVENTS`                                                                                                           | `false`                            | Record detailed Android boot events for troubleshooting.                                                                         |
| `ENABLE_API_DOCS`                                                                                                                       | `false`                            | Serve the orchestrator's internal Swagger UI.                                                                                    |

### Web

The web service serves the console and handles accounts and sessions.

| Variable                                         | Default                  | Purpose                                                                                |
| ------------------------------------------------ | ------------------------ | -------------------------------------------------------------------------------------- |
| `INITIAL_ADMIN_PASSWORD`                         | generated                | Password for `admin` when the database is first created.                               |
| `NEXTAUTH_SECRET` / `NEXTAUTH_SECRET_FILE`       | generated in `/app/data` | Session signing secret.                                                                |
| `MFA_ENCRYPTION_KEY` / `MFA_ENCRYPTION_KEY_FILE` | generated in `/app/data` | Encrypts stored MFA secrets. At least 32 characters. Back it up with the web database. |
| `REBROID_TLS_CERT_DAYS`                          | `825`                    | Validity of the generated certificate.                                                 |

### Display sidecar and external ADB broker

`display-sidecar` streams virtual devices. `external-adb` runs the same image for USB and TCP devices.

| Variable                               | Default   | Purpose                                                                      |
| -------------------------------------- | --------- | ---------------------------------------------------------------------------- |
| `DISPLAY_WEBRTC_STUN_URLS`             | empty     | Comma-separated STUN URLs offered to browsers.                               |
| `DISPLAY_SESSION_MAX_ACTIVE`           | `64`      | Concurrent viewer sessions.                                                  |
| `DISPLAY_SESSION_TTL_SECONDS`          | `900`     | Viewer session lifetime between renewals.                                    |
| `DISPLAY_SESSION_MAX_LIFETIME_SECONDS` | `3600`    | Hard limit on a viewer session's lifetime.                                   |
| `SCRCPY_VIDEO_ENCODER`                 | automatic | Android video encoder to request, for devices with a broken default encoder. |
| `ADB_PATH`                             | bundled   | Override the bundled `adb` executable.                                       |

### Firewall agent

| Variable           | Default | Purpose                                                              |
| ------------------ | ------- | -------------------------------------------------------------------- |
| `FIREWALL_ADAPTER` | `auto`  | Force a backend: `docker-iptables`, `podman-iptables` or `nftables`. |

## Internal secrets

The orchestrator generates a shared service secret and the external broker secret in the `shared-secrets` volume. Other services mount it read-only. You do not need to set `ORCHESTRATOR_SHARED_SECRET` or `EXTERNAL_ADB_BROKER_SECRET` yourself. To rotate the broker secret, see [External ADB key rotation](operations.md#external-adb-key-rotation).
