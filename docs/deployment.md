# Deployment

Rebroid ships as a Docker Compose stack for a single Linux host. For settings not covered here, see [Configuration](configuration.md).

## Host requirements

[Compatibility](compatibility.md#supported-hosts) lists the supported versions.

- Native Linux on x86-64 (amd64), kernel 5.15 or later. Docker Desktop, Podman machine and other VM-backed desktop engines are not supported.
- A **rootful** Docker Engine 26.0 or later, or rootful Podman 5.4 or later with Netavark. Rootless engines cannot run ReDroid's privileged containers or manage host firewall rules.
- Docker Compose 2.30 or later.
- Android binder support and the iptables filter modules in the kernel. See [ReDroid host checks](#redroid-host-checks).
- For the optional [firewall agent](#components): a host firewall Rebroid can manage, either Docker's `DOCKER-USER` chain (iptables), nftables, or Podman with Netavark. [Egress gateways](egress-gateways.md#host-requirements) need a little more.
- Internet access for image pulls or builds, Android images and OCR models. OCR models (about 40 MB) download from Hugging Face on first start, with Baidu AI Studio, ModelScope and Baidu BOS as fallbacks.
- For Google Play images: at least 10 GB free disk and 3 GB (4 GB recommended) of memory available to Docker.

Rebroid starts privileged Android containers, or [restricted and hardened](#android-container-profiles) ones that keep `SYS_ADMIN`, and controls the container engine through its socket. Treat administrator access to Rebroid as root access to the host.

## Install

### Build from source

```bash
git clone https://github.com/maeek/rebroid.git
cd rebroid/deploy
docker compose up -d --build
```

Nothing needs configuring. Egress gateways use the published adapter image; to build it from this checkout as well, run `docker compose --profile egress-adapter build`. On first start the stack generates its internal secrets, a self-signed certificate and an initial administrator password, and stores them in Docker volumes.

Run every `docker compose` command in these guides from the `deploy` directory. Settings go in `deploy/.env`, which Compose reads; start from [`.env.example`](../deploy/.env.example). See [Configuration](configuration.md) for every setting.

### Run a tagged release

Prebuilt, signed `linux/amd64` images are published to `ghcr.io/maeek/rebroid`: `app`, `display-sidecar`, `ocr-sidecar`, `egress-adapter` and `host-agent`. Rebroid pulls `egress-adapter` itself when the first [egress gateway](egress-gateways.md) starts, and `host-agent` runs on other [libvirt hosts](#virtual-machine-hosts). Check out the [latest release](https://github.com/maeek/rebroid/releases/latest) and set `REBROID_IMAGE_TAG` in `deploy/.env` to the same tag, so the Compose file and the images match. For example, for v1.0.0:

```bash
git checkout v1.0.0
echo REBROID_IMAGE_TAG=v1.0.0 >> .env
docker compose pull
docker compose up -d --no-build
```

Without `REBROID_IMAGE_TAG`, Compose runs the `latest` images, which move to each new release, including new major versions, on the next `pull`. [Image tags](compatibility.md#image-tags) lists the other choices.

Use `--no-build` wherever these guides say `--build`. Building replaces the downloaded images with images of your checkout under the same names.

The first Google Play image build also builds its patch worker image locally, which takes a few extra minutes.

## Components

[`deploy/compose.yaml`](../deploy/compose.yaml) lists every service Rebroid runs, and all of them start by default. Three are optional.

| Service           | What it does                                                                                                                   | Runs with                                                                                                    |          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | -------- |
| `rebroid`         | The web console, its HTTPS entry point (nginx) and the orchestrator, which manages Android containers, workflows and settings. | root and the container engine socket for the orchestrator; the console and nginx run as an unprivileged user | Required |
| `display-sidecar` | Streams the screens of virtual devices.                                                                                        | An unprivileged user, no capabilities                                                                        | Required |
| `firewall-agent`  | Applies each device's outbound network rules on the host.                                                                      | root, the host network, only `NET_ADMIN` and `NET_RAW`                                                       | Optional |
| `external-adb`    | Connects phones and VMs over your network or USB.                                                                              | An unprivileged user, no capabilities, your LAN and optionally USB                                           | Optional |
| `ocr-sidecar`     | Reads text on device screens for workflows. About 1.1 GB.                                                                      | An unprivileged user, no capabilities                                                                        | Optional |

Without an optional service:

- **`firewall-agent`**: devices get unrestricted outbound access, including to your LAN, and the per-device network access choice is unavailable. Only users with the **Use internet** permission can create devices, and devices cannot be cloned. Devices already set to **Approved destinations only** cannot start until you add the service back. [Egress gateways](egress-gateways.md) are unavailable too. Rebroid no longer runs a root container in the host network, and the host needs no manageable firewall.
- **`external-adb`**: you cannot connect phones or VMs. Rebroid no longer runs a container that reaches your LAN or USB devices.
- **`ocr-sidecar`**: workflows cannot read text on the screen, and the stack downloads about 1.1 GB less.

`display-sidecar` is limited to 4 GB of memory, 4 CPUs and 4096 processes. Other limits go in `deploy/compose.override.yaml`. `rebroid` and `display-sidecar` join every device network and run with IP forwarding off, so devices cannot reach each other through them.

Only `rebroid` publishes a TCP port on the host: `3443`, for the console and for [agents of other hosts](#virtual-machine-hosts). The other services listen only on Compose's private networks, over plain HTTP: `ocr-sidecar` on port 8100, without authentication, and `display-sidecar` and `external-adb` on port 8000, which require a generated secret. Do not publish these ports, and do not attach other containers to the `platform` or `external-adb` networks in `deploy/compose.override.yaml`: anything on them can send images to the OCR service.

To remove one, delete its service from `deploy/compose.yaml` and the `rebroid` environment line named in its comment, then apply the change:

```bash
docker compose up -d --remove-orphans
```

Its feature then shows as unavailable under **Administration → System → Features**, with what Rebroid found missing, for example `Firewall agent socket not configured. Set FIREWALL_AGENT_SOCKET.` Rebroid checks each feature at startup, every minute and when you choose **Check again** on that page. To add it back, restore both parts from the `compose.yaml` of your release and run the same command. Keep your edit when you update to a new release.

### First sign-in

```bash
docker compose exec rebroid cat /app/web-data/initial-admin-password
```

Open `https://localhost:3443` and sign in as `admin`. You can change the password or choose **Skip password change**. Once `admin` sets a new password, here or later under account settings, Rebroid deletes the generated password file. To move an instance from another host, choose **Restore from backup** instead. See [Restore a backup](operations.md#restore-a-backup).

Next, and after MFA setup when your account policy requires it, Rebroid asks what the install is for. Select one or more of:

- **Android**: virtual Android devices and connected phones. It needs Docker, so selecting it selects Docker too.
- **Docker**: the Docker administration pages, container image pulls and image builds.
- **Virtual machines**: libvirt hosts and their machines. Without a local libvirt socket you can still select it and add remote hosts afterwards.

Android and Docker start selected when Docker is available. A tile Rebroid cannot use is disabled and says why:

| Message                                                             | Fix                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `Docker socket not found at <path>. Mount the Docker socket there.` | Mount the container engine socket into the `rebroid` service, then choose **Check again**. |
| `Docker socket found, but the engine is not responding.`            | Start the Docker or Podman daemon, then choose **Check again**.                            |

The choice only sets features. Change it later under **Administration → System → Features**. Only the first administrator sees this step, once. Updated installs and restored backups skip it and keep their features.

## HTTPS

The `rebroid` service terminates HTTPS on port `3443` with nginx, using a self-signed certificate it generates and stores in the `web-data` volume.

### LAN access

Rebroid answers only to `localhost`, `127.0.0.1` and the names its certificate covers. To open it from other machines, list the host names or IPs browsers will use in `deploy/.env`:

```bash
REBROID_TLS_HOSTS=192.168.1.11,rebroid.lan
```

Then apply it with `docker compose up -d`. Other names get `421 Misdirected Request`. When the list changes, the certificate is regenerated and must be trusted again.

### Trust the certificate

Export the certificate:

```bash
docker compose cp rebroid:/app/web-data/certificates/rebroid-web.crt ./rebroid-web.crt
```

Debian or Ubuntu:

```bash
sudo cp rebroid-web.crt /usr/local/share/ca-certificates/rebroid-web.crt
sudo update-ca-certificates
```

macOS:

```bash
sudo security add-trusted-cert -d -r trustAsRoot -k /Library/Keychains/System.keychain rebroid-web.crt
```

Restart the browser afterwards. Alternatively, put Rebroid behind a reverse proxy with a publicly trusted certificate.

## Reverse proxy

Use a dedicated hostname, such as `rebroid.example.com`, served at the root path, and add it to `deploy/.env`:

```bash
REBROID_TLS_HOSTS=rebroid.example.com
```

Then connect the proxy in one of two ways.

**Proxy on the host**, such as nginx or Caddy. Add the proxy overlay, which publishes HTTPS and the WebRTC UDP ports on `127.0.0.1` only, to `deploy/.env`:

```bash
COMPOSE_FILE=compose.yaml:compose.proxy.yaml
```

Apply it with `docker compose up -d` and forward to `https://127.0.0.1:3443`. For a proxy on another host, set `REBROID_PROXY_BIND_ADDRESS` to a private interface and firewall the port so only the proxy can reach it.

**Proxy in a container**, such as Nginx Proxy Manager or Traefik. Join `rebroid` to the proxy's Docker network in `deploy/compose.override.yaml`, replacing `proxy_network` with that network's name:

```yaml
services:
  rebroid:
    networks: [proxy]
    # Optional: do not publish 3443 on the host.
    ports: !reset []

networks:
  proxy:
    name: proxy_network
    external: true
```

Apply it with `docker compose up -d` and forward to `https://rebroid:3443`.

Keep public access closed until you have signed in and changed the initial password.

Your proxy must:

- Connect to Rebroid over HTTPS. If it verifies the certificate, trust the exported [certificate](#trust-the-certificate) and verify the name `localhost` or a name in `REBROID_TLS_HOSTS`.
- Preserve the browser's `Host` header, path, query and `Origin` header. The host name must be in `REBROID_TLS_HOSTS`.
- Allow WebSocket upgrades and long-lived connections.
- Disable buffering, caching and compression for proxied responses.
- Accept request bodies up to 513 MiB for APK uploads. If the proxy is nginx with HTTP/2 on, also set `client_body_buffer_size 4m;`: nginx sizes each upload's HTTP/2 window from it, and the 16 KB default caps uploads near 1 MB/s on high-latency links such as a VPN.
- Keep the site out of CDN caches and keep query strings out of access logs (the live event stream carries short-lived tokens in the query).

Agents of [other hosts](#virtual-machine-hosts) connect through the proxy as well, with a WebSocket at `/host-agents/connect`. There can be several proxies in a row, and each may end TLS: the agent and Rebroid encrypt their connection and check each other inside the WebSocket. If a proxy asks for a sign-in of its own, exempt that path. To let only your hosts connect, limit the path to their addresses in the proxy.

### Client addresses

Set `REBROID_TRUSTED_PROXIES` in `deploy/.env` to the proxy's IP or CIDR **as seen by the `rebroid` container** so sign-in rate limits and audit events record real client addresses. With Docker port publishing this can be a bridge gateway address; for a proxy container, use the proxy network's subnet. To find it, set `REBROID_LOG_LEVEL=debug`, restart with `docker compose up -d`, and check `remoteAddress` in the `edge` line for a request to `/login` in `docker compose logs rebroid`, or in the container's Logs tab with the source set to edge. Remove the setting afterwards. Your public proxy should replace any incoming `X-Forwarded-For` header.

### Examples

nginx: use [deploy/examples/nginx-reverse-proxy.conf](../deploy/examples/nginx-reverse-proxy.conf).

Caddy on the same host, with the Rebroid certificate copied to `/etc/caddy/rebroid-web.crt`:

```caddyfile
rebroid.example.com {
    reverse_proxy https://127.0.0.1:3443 {
        header_up Host {http.request.hostport}
        transport http {
            tls_server_name localhost
            tls_trust_pool file /etc/caddy/rebroid-web.crt
            compression off
        }
    }
}
```

In Nginx Proxy Manager, set the proxy host's scheme to `https`, the forward hostname to `rebroid` and the port to `3443`, and turn on **Websockets Support**. If HTTP/2 support is on, add `client_body_buffer_size 4m;` under **Advanced > Custom Nginx Configuration**, or turn HTTP/2 off, so APK uploads run at full speed.

### WebRTC media

Without extra setup, remote viewers fall back to WebSocket video through the HTTPS origin after two failed WebRTC attempts. If WebRTC could not connect, they try it again after 30 minutes. For direct WebRTC:

1. In `deploy/.env`, set `REBROID_WEBRTC_BIND_ADDRESS` to the host interface that receives UDP (with the proxy overlay).
2. Set `DISPLAY_WEBRTC_ICE_HOST` to the IP or hostname browsers can reach over UDP. If the HTTPS hostname points at a CDN or another host, use a different name here.
3. Allow or forward UDP `40000` (virtual devices) and `40002` (external devices).

### Check the proxy

Request `/edge-health` through the proxy and expect `200`. Then sign in, upload an APK, and open a live screen, a workflow run and a container terminal to confirm WebSockets work.

## External Android devices

Rebroid can connect USB phones and TCP-reachable Android devices or VMs through the optional `external-adb` service, which runs by default. See [Components](#components).

1. Enable **External devices** under **Administration → System → Features**.
2. For TCP devices, open **Administration → Android → External devices** and choose **Allow network** to approve an IPv4 CIDR such as `10.20.0.0/24` (use `/32` for a single address), or choose **Edit as text** to paste the whole list, one range per line. Nothing is allowed by default.
3. Add the device from **Devices → Add device → Connect existing device**. See the [user guide](user-guide.md#external-android-devices).

**Device LAN.** The broker blocks its own Compose networks. If phones sit on a directly attached LAN, set `EXTERNAL_ADB_DEVICE_INTERFACE` in `deploy/.env` to that interface's name as seen inside the broker container.

**Wireless pairing.** Pairing with a six-digit code works across routed networks. QR pairing also needs the phone's mDNS announcements to reach the broker, which the default Docker bridge usually blocks; use code pairing or an mDNS reflector.

**USB.** In `deploy/.env`, add the USB overlay and list the approved host USB ports (as reported by `adb devices -l`) and the numeric group that owns the Android USB device nodes through your udev rules:

```bash
COMPOSE_FILE=compose.yaml:compose.usb.yaml
EXTERNAL_ADB_USB_PORTS=1-2
EXTERNAL_ADB_USB_GID=1002
```

Apply it with `docker compose up -d`. Only administrators can enroll USB devices.

The broker's ADB keys live in the `external-adb-keys` volume. Deleting the volume means every device must approve the new key.

## Virtual machine hosts

Rebroid runs virtual machines on libvirt hosts. A host needs libvirt 8.0 and QEMU 6.2 or later. Turn on virtual machines under **Administration → System → Features**, then add each host in one of two ways:

| Connection | How it works                                                                    |                                         |
| ---------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| Agent      | A Rebroid container on the host connects to Rebroid. The host opens no port.    | Recommended                             |
| SSH        | Rebroid connects to the host's SSH server and runs `virt-ssh-helper` or `nc`.   | For hosts where the agent cannot run    |

Either way, Rebroid gets full control of the host's libvirt, which is the same as root access to the host.

### Add a host with an agent

The host needs Docker and must reach the address you open Rebroid at, directly or through a [reverse proxy](#reverse-proxy). It can be behind NAT.

1. Open **Administration → Virtual machines → Hosts**, choose **Add host** and keep **Agent** selected.
2. Enter a name and the **Rebroid address**, such as `https://rebroid.example.com` or `https://192.168.1.11:3443`. It starts with the address of the page. Change it if the libvirt host reaches Rebroid at another one, which does not have to be in `REBROID_TLS_HOSTS`.
3. Pick **docker run** or **Compose** and choose **Add host and copy**. On the host, run the command as root, or save the file as `compose.yaml` and run `docker compose up -d`. It works once, within an hour, and holds a secret, so do not share it.
4. The dialog shows the host's name and address when its agent connects. Check that it is the host you meant.

Both start a container named `rebroid-host-agent`, which mounts `/var/run/libvirt` and `/var/lib/libvirt/qemu` and keeps its key in the volume of the same name. Compose puts the name of its project before the volume's.

- **SELinux.** If the agent's log reports that the libvirt socket refused access, add `--security-opt label=disable` to the `docker run` command, or `security_opt: [label=disable]` to the service.
- **Podman.** Replace `docker` with `podman` in the command. This is not tested yet.
- **No internet on the host.** Load the `host-agent` image from the [archives](#offline-hosts) before you start it.

[Operations](operations.md#virtual-machine-hosts) covers updating agents, moving Rebroid and what to do when a host stays unreachable.

### Add a host over SSH

Not recommended: it is slower, and some features need an agent. The host needs an SSH server and a user who may use libvirt's system socket, usually `root` or a member of the `libvirt` group.

1. Choose **Add host**, then **SSH**, and enter the host's address, port and user. If you know the fingerprint of its host key, enter it under **Advanced**.
2. Run the command Rebroid shows on the host as that user. It adds Rebroid's key to `authorized_keys`, limited to libvirt and port forwarding.
3. Confirm that you added the key. Rebroid connects by itself.

To move the host to an agent later, choose **Switch to an agent** on its page. Its machines keep their owners, tags and notes.

### Use the libvirt of the Rebroid host

Mount its directories into `rebroid` in `deploy/compose.override.yaml` and apply it with `docker compose up -d`:

```yaml
services:
  rebroid:
    environment:
      LIBVIRT_LOCAL_HOST_ENABLED: "true"
    volumes:
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
```

The host appears in the list by itself.

## Podman

Rootful Podman with Netavark works through its Docker-compatible socket. Mount it with this line in `deploy/.env`:

```bash
CONTAINER_ENGINE_SOCKET=/run/podman/podman.sock
```

and point Compose at it when you run it:

```bash
DOCKER_HOST=unix:///run/podman/podman.sock docker compose up -d --build
```

If SELinux blocks the orchestrator from opening the socket, set `security_opt: [label=disable]` on the `rebroid` service in `deploy/compose.override.yaml`.

## ReDroid host checks

If Android exits right after starting, check the host:

```bash
docker info
ls -la /dev/binderfs /dev/binder /dev/hwbinder /dev/vndbinder
```

The binder devices must exist. See the [ReDroid documentation](https://github.com/remote-android/redroid-doc) for kernel module setup on your distribution.

Each device adds iptables rules inside Android that keep its own apps away from its ADB service. They need these host kernel modules:

| Module                                                         | Needed for                                                                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ip_tables`, `ip6_tables`, `iptable_filter`, `ip6table_filter` | Required. Without them, devices fail to start with "Could not block apps on the device from connecting to it".                                                    |
| `xt_owner`, `xt_addrtype`                                      | Recommended. Without them, devices still start, but apps are blocked only from the ADB port rather than from every local port. **Health** shows a warning. |

Load them and keep them loaded after a reboot:

```bash
sudo modprobe -a ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype
printf '%s\n' ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype | sudo tee /etc/modules-load.d/rebroid.conf
```

Restart affected devices afterwards.

If `modprobe` cannot find a module, install your distribution's extra kernel modules, such as `linux-modules-extra-$(uname -r)` on Ubuntu. On SELinux hosts, setting `CONTAINER_SECURITY_OPTS=label=disable` in `deploy/.env` may be required. Other runtime options are listed in [Configuration](configuration.md#android-runtime).

Rebroid is tested with ReDroid 13 to 16 images. Other images may work.

## Android container profiles

Choose how Android containers start under **Administration → Android → Defaults → Container security**. `REDROID_CONTAINER_PROFILE` and `REDROID_CGROUPNS_MODE` in `deploy/.env` only set the starting value until an administrator saves this section. **Administration → Security → Security audit** shows the result of the current settings and what the host still exposes.

| Profile    | How Android starts                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Privileged | With `--privileged`: every capability, every host device and no AppArmor, SELinux or seccomp confinement. This is the default.         |
| Restricted | Without `--privileged`, with the access listed below.                                                                                  |
| Hardened   | Like Restricted, with narrower device access, `/sys` and system calls. Not yet verified with every ReDroid image and container engine. |

A **Restricted** container gets only this:

- Capabilities: all are dropped, then `SYS_ADMIN`, `NET_ADMIN`, `NET_RAW`, `NET_BIND_SERVICE`, `SYS_PTRACE`, `SYS_NICE`, `SYS_RESOURCE`, `IPC_LOCK`, `KILL`, `CHOWN`, `FOWNER`, `FSETID`, `DAC_OVERRIDE`, `DAC_READ_SEARCH`, `SETUID`, `SETGID`, `SETPCAP`, `WAKE_ALARM`, `BLOCK_SUSPEND`, `AUDIT_CONTROL`, `SYSLOG`, `SYS_CHROOT` and `MKNOD` are added.
- The host's `/sys`, mounted read-write, including the cgroup, BPF, debugfs and tracefs file systems mounted beneath it.
- Access to every character device the container creates, which Android's binder devices need.
- The host's loop devices, because Android 16 mounts its system modules from them. Root in Android can therefore read and change files the host has mounted through a loop device.
- `apparmor=unconfined` and `label=disable` security options, which `--privileged` also implies.
- `/dev/dma_heap`, `/dev/uinput` and `/dev/fuse` when the host has them, besides `REDROID_DEVICES` and `REDROID_OPTIONAL_DEVICES`. The screen encoder of the live viewer needs `/dev/dma_heap`, which kernels built with `CONFIG_DMABUF_HEAPS` provide.

A **Hardened** container gets the same, except:

- Only binder's character devices, by the major number the host lists in `/proc/devices`, besides the loop devices and the devices mapped above.
- The host's `/sys` without the file systems mounted beneath it.
- The container engine's default seccomp profile without the rule that allows `open_by_handle_at`.

Hardened needs the orchestrator to run on the same host as the container engine, to read the binder major number. A device does not start with it otherwise. The engine must support non-recursive bind mounts, which Docker does from version 19.03. Podman support is not verified.

In both profiles Android's init still changes some kernel settings that apply to the whole host, and the container keeps `SYS_ADMIN` without AppArmor confinement. Other host devices are not visible inside Android, unlike with `--privileged`. Map any that devices need with `REDROID_DEVICES`. **Host GPU** rendering maps its render node itself.

The host needs the same binder support as for privileged containers: the kernel must offer the `binder` filesystem, listed in `/proc/filesystems`.

A stopped device created with another profile or cgroup namespace is replaced with a new container on its next start, so a change applies once each device is stopped and started again. Persistent profiles are kept. If Android does not finish booting, choose the previous profile, save, and stop and start the device again. A device that stops right away with exit code 0 failed during Android's boot: without `--privileged`, Android's init exits that way instead of restarting.

Android 16 needs the host's `loop` kernel module, with any profile. If the module is not loaded, `lsmod | grep loop` prints nothing: load it with `sudo modprobe loop`, unless the kernel has it built in.

## Android GPU rendering on Linux

Android uses software rendering by default. To render with the host GPU:

1. On the Docker host, find the GPU's render node with `ls -l /dev/dri/renderD*` (use `ls -l /dev/dri/by-path` to tell several GPUs apart).
2. Under **Administration → Android → Defaults → Hardware Acceleration**, choose **Host GPU**, enter the node (for example `/dev/dri/renderD128`) and save.
3. Stop and start a device to apply it. Persistent profiles are kept.
4. Confirm that Android reports the GPU, for example in the GLES line of `adb shell dumpsys SurfaceFlinger`. A renderer such as SwiftShader or llvmpipe means rendering is still in software.

If Android fails to boot, switch back to **Software**, save, and start the device again. If a device starts but reports an ADB timeout, use **Restart display service** under **Administration → Android → Display** (this interrupts open viewers) and retry.

## Updates

Read the [release notes](https://github.com/maeek/rebroid/releases) or [CHANGELOG.md](../CHANGELOG.md) of every release between yours and the new one, and do what their upgrade notes say. You can skip releases.

- **Minimum version:** updates are supported from v0.7.0 or later. Earlier versions cannot be upgraded: install fresh and set up your devices and workflows again.
- **Back up first:** take a [backup](operations.md#backups) and keep a copy off the host. If your version has no **Backups** page yet, make a [manual copy](operations.md#manual-copy).
- **No downgrades:** Rebroid migrates its databases when the new version starts, and older versions refuse to start on them. To go back, restore the backup you took before updating with the older version running.

If you run releases, check out the new release tag, set `REBROID_IMAGE_TAG` in `.env` to it, then pull. For example, for v1.0.1:

```bash
git fetch --tags
git checkout v1.0.1
# set REBROID_IMAGE_TAG=v1.0.1 in .env
docker compose pull
docker compose up -d --no-build
```

If you build from source:

```bash
git pull
docker compose up -d --build
```

After updating, check **Administration → System → Health**: every service should be healthy and **This host** should show the new version. Then [update the agents](operations.md#update-an-agent) of your virtual machine hosts.

Releases with [egress gateways](egress-gateways.md) create new device networks with IPv6 off. Existing device networks keep their settings.

### Offline hosts

[deploy/save-docker-images.sh](../deploy/save-docker-images.sh) builds the Rebroid images with Docker or Podman and exports them to archives with an `images.txt` list. [deploy/load-docker-images.sh](../deploy/load-docker-images.sh) loads that list on the target host with Docker or Podman. Both accept an optional archive directory and honour `CONTAINER_ENGINE`. Export archives made by older versions again. Then start without building:

```bash
docker compose up -d --no-build --pull never
```

The target host still needs access to ReDroid images, OCR models and any Google Play packages it uses. The first Google Play image build also downloads packages for its patch worker.
