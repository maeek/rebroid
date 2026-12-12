# Deployment

Rebroid ships as a Docker Compose stack for a single Linux host. For settings not covered here, see [Configuration](configuration.md).

## Host requirements

- Native Linux on x86-64 (amd64). Docker Desktop, Podman machine and other VM-backed desktop engines are not supported.
- A **rootful** Docker Engine, or rootful Podman with Netavark. Rootless engines cannot run ReDroid's privileged containers or manage host firewall rules.
- Docker Compose 2.24.4 or later.
- Android binder support and the iptables filter modules in the kernel. See [ReDroid host checks](#redroid-host-checks).
- A host firewall Rebroid can manage: Docker's `DOCKER-USER` chain (iptables), nftables, or Podman with Netavark.
- Internet access for image pulls or builds, Android images and OCR models. OCR models (about 40 MB) download from Hugging Face on first start, with Baidu AI Studio, ModelScope and Baidu BOS as fallbacks.
- For Google Play images: at least 10 GB free disk and 3 GB (4 GB recommended) of memory available to Docker.

Rebroid starts privileged Android containers and controls the container engine through its socket. Treat administrator access to Rebroid as root access to the host.

## Install

### Build from source

```bash
git clone https://github.com/maeek/rebroid.git
cd rebroid
docker compose -f deploy/compose.yaml up -d --build
```

No `.env` file is needed. On first start the stack generates its internal secrets, a self-signed certificate and an initial administrator password, and stores them in Docker volumes.

### Run a tagged release

Prebuilt `linux/amd64` images are published to `ghcr.io/maeek/rebroid`. Check out the matching tag so the Compose files match the images, then use the release overlay:

```bash
git checkout v0.1.0
export REBROID_IMAGE_TAG=v0.1.0
docker compose -f deploy/compose.yaml -f deploy/compose.release.yaml pull
docker compose -f deploy/compose.yaml -f deploy/compose.release.yaml up -d --no-build
```

Pass the same `-f` files to every later Compose command for this deployment. If you plan to build Google Play images, also pull the patch worker:

```bash
docker pull "ghcr.io/maeek/rebroid/gapps-patcher:${REBROID_IMAGE_TAG}"
```

Set `REBROID_IMAGE_PREFIX` to use images from another registry namespace.

### First sign-in

```bash
docker compose -f deploy/compose.yaml exec web cat /app/data/initial-admin-password
```

Open `https://localhost:3443` and sign in as `admin`. You can change the password or choose **Skip password change**.

## HTTPS

The `edge` service (nginx) terminates HTTPS on port `3443` using a self-signed certificate that the `web` service generates and stores in the `web-data` volume.

### LAN access

The certificate covers `localhost` and `127.0.0.1` by default. To open Rebroid from other machines, list the host names or IPs browsers will use:

```bash
REBROID_TLS_HOSTS=192.168.1.11,localhost,127.0.0.1 \
  docker compose -f deploy/compose.yaml up -d
```

Keep the value in your shell or a `deploy/.env` file for later starts. When the list changes, the certificate is regenerated and must be trusted again.

### Trust the certificate

Export the certificate:

```bash
docker compose -f deploy/compose.yaml cp web:/app/data/certificates/rebroid-web.crt ./rebroid-web.crt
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

Use a dedicated hostname, such as `rebroid.example.com`, served at the root path. Apply the proxy overlay after the base file and any release overlay:

```bash
export REBROID_PUBLIC_HOSTS=rebroid.example.com
docker compose -f deploy/compose.yaml -f deploy/compose.proxy.yaml up -d --build
```

The overlay binds HTTPS to `127.0.0.1:3443` and the WebRTC UDP ports to `127.0.0.1`. For a proxy on another host, set `REBROID_PROXY_BIND_ADDRESS` to a private interface and firewall the port so only the proxy can reach it. Keep public access closed until you have signed in and changed the initial password.

Your proxy must:

- Connect to the edge over HTTPS and trust the exported [edge certificate](#trust-the-certificate), verifying the name `localhost` (or a name in `REBROID_TLS_HOSTS`).
- Preserve the browser's `Host` header, path, query and `Origin` header.
- Allow WebSocket upgrades and long-lived connections.
- Disable buffering, caching and compression for proxied responses.
- Accept request bodies up to 513 MiB for APK uploads. If the proxy is nginx with HTTP/2 on, also set `client_body_buffer_size 4m;`: nginx sizes each upload's HTTP/2 window from it, and the 16 KB default caps uploads near 1 MB/s on high-latency links such as a VPN.
- Keep the site out of CDN caches and keep query strings out of access logs (event streams carry short-lived tokens in the query).

### Client addresses

Set `REBROID_TRUSTED_PROXIES` to the proxy's IP or CIDR **as seen by the edge container** so sign-in rate limits and audit events record real client addresses. With Docker port publishing this can be a bridge gateway address; check the first field of the edge access log for a request to `/login` to find it. Your public proxy should replace any incoming `X-Forwarded-For` header.

### Examples

nginx: use [deploy/examples/nginx-reverse-proxy.conf](../deploy/examples/nginx-reverse-proxy.conf).

Caddy on the same host, with the edge certificate copied to `/etc/caddy/rebroid-web.crt`:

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

In Nginx Proxy Manager, turn on WebSocket support for the host. If HTTP/2 support is on, add `client_body_buffer_size 4m;` under **Advanced > Custom Nginx Configuration**, or turn HTTP/2 off, so APK uploads run at full speed.

### WebRTC media

Without extra setup, remote viewers fall back to WebSocket video through the HTTPS origin. For direct WebRTC:

1. Set `REBROID_WEBRTC_BIND_ADDRESS` to the host interface that receives UDP.
2. Set `DISPLAY_WEBRTC_ICE_HOST` to the IP or hostname browsers can reach over UDP. If the HTTPS hostname points at a CDN or another host, use a different name here.
3. Allow or forward UDP `40000` (virtual devices) and `40002` (external devices).

### Check the proxy

Request `/edge-health` through the proxy and expect `200`. Then sign in, upload an APK, and open a live screen, a workflow run and a container terminal to confirm WebSockets work.

## External Android devices

Rebroid can connect USB phones and TCP-reachable Android devices or VMs through the `external-adb` service, which is part of the default stack.

1. Enable **External devices** under **Administration → Platform settings → Feature management**.
2. For TCP devices, open **Administration → Device infrastructure → External device broker (ADB)** and choose **Allow network** to approve an IPv4 CIDR such as `10.20.0.0/24` (use `/32` for a single address). Nothing is allowed by default.
3. Add the device from **Devices → Add device → Connect existing device**. See the [user guide](user-guide.md#external-android-devices).

**Device LAN.** The broker blocks its own Compose networks. If phones sit on a directly attached LAN, set `EXTERNAL_ADB_DEVICE_INTERFACE` to that interface's name as seen inside the broker container.

**Wireless pairing.** Pairing with a six-digit code works across routed networks. QR pairing also needs the phone's mDNS announcements to reach the broker, which the default Docker bridge usually blocks; use code pairing or an mDNS reflector.

**USB.** Add the USB overlay and list the approved host USB ports (as reported by `adb devices -l`) and the numeric group that owns the Android USB device nodes through your udev rules:

```bash
EXTERNAL_ADB_USB_PORTS=1-2 EXTERNAL_ADB_USB_GID=1002 \
  docker compose -f deploy/compose.yaml -f deploy/compose.usb.yaml up -d
```

Keep the overlay in later commands. Only administrators can enroll USB devices.

The broker's ADB keys live in the `external-adb-keys` volume. Deleting the volume means every device must approve the new key.

## Podman

Rootful Podman with Netavark works through its Docker-compatible socket:

```bash
DOCKER_HOST=unix:///run/podman/podman.sock \
CONTAINER_ENGINE_SOCKET=/run/podman/podman.sock \
  docker compose -f deploy/compose.yaml up -d --build
```

If SELinux blocks the orchestrator from opening the socket, add an override that sets `security_opt: [label=disable]` on the `orchestrator` service.

## ReDroid host checks

If Android exits right after starting, check the host:

```bash
docker info
ls -la /dev/binderfs /dev/binder /dev/hwbinder /dev/vndbinder
```

The binder devices must exist. See the [ReDroid documentation](https://github.com/remote-android/redroid-doc) for kernel module setup on your distribution.

Each device adds iptables rules inside Android that keep its own apps away from its ADB service. They need these host kernel modules:

| Module                                                         | Needed for                                                                                                                                                                   |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ip_tables`, `ip6_tables`, `iptable_filter`, `ip6table_filter` | Required. Without them, privileged devices fail to start with "Could not block apps on the device from connecting to it".                                                    |
| `xt_owner`, `xt_addrtype`                                      | Recommended. Without them, privileged devices still start, but apps are blocked only from the ADB port rather than from every local port. **System health** shows a warning. |

Load them and keep them loaded after a reboot:

```bash
sudo modprobe -a ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype
printf '%s\n' ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype | sudo tee /etc/modules-load.d/rebroid.conf
```

Restart affected devices afterwards.

If `modprobe` cannot find a module, install your distribution's extra kernel modules, such as `linux-modules-extra-$(uname -r)` on Ubuntu. On SELinux hosts, setting `CONTAINER_SECURITY_OPTS=label=disable` on the orchestrator may be required. Other runtime options are listed in [Configuration](configuration.md#orchestrator).

Rebroid is tested with ReDroid 13 to 16 images. Other images may work.

## Android GPU rendering on Linux

Android uses software rendering by default. To render with the host GPU:

1. On the Docker host, find the GPU's render node with `ls -l /dev/dri/renderD*` (use `ls -l /dev/dri/by-path` to tell several GPUs apart).
2. Under **Administration → Platform settings → Android defaults → Hardware Acceleration**, choose **Host GPU**, enter the node (for example `/dev/dri/renderD128`) and save.
3. Stop and start a device to apply it. Persistent profiles are kept.
4. Confirm that Android reports the GPU, for example in the GLES line of `adb shell dumpsys SurfaceFlinger`. A renderer such as SwiftShader or llvmpipe means rendering is still in software.

If Android fails to boot, switch back to **Software**, save, and start the device again. If a device starts but reports an ADB timeout, use **Restart display service** under **Administration → Device infrastructure → Managed display service** (this interrupts open viewers) and retry.

## Updates

Pull or rebuild, then recreate the stack with the same Compose files:

```bash
git pull
docker compose -f deploy/compose.yaml up -d --build
```

While Rebroid is in pre-release, a release can change the database schema without a migration. Read [Stored state](operations.md#stored-state) and back up first.

### Offline hosts

[deploy/save-docker-images.sh](../deploy/save-docker-images.sh) builds the Rebroid images with Docker or Podman and exports them to archives with an `images.txt` list. [deploy/load-docker-images.sh](../deploy/load-docker-images.sh) loads that list on the target host with Docker or Podman. Both accept an optional archive directory and honour `CONTAINER_ENGINE`. Export archives made by older versions again. Then start without building:

```bash
docker compose -f deploy/compose.yaml up -d --no-build --pull never
```

The target host still needs access to ReDroid images, OCR models and any Google Play packages it uses.
