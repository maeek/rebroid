# Deployment

How to install Rebroid on a Linux server with Docker Compose, open it from other computers, update it and set up each feature.
[Configuration](configuration.md) lists every setting.

## Host requirements

- Native Linux on x86-64, with Docker Engine running as root and Docker Compose.
  Rootful Podman [works too](#podman).
  [Supported hosts](compatibility.md#supported-hosts) has the versions.
- For Android devices: binder support and a few kernel modules.
  See [ReDroid host checks](#redroid-host-checks).
- Internet access, to download images.
  If you use text recognition, its models (about 40 MB) download on the first start, from Hugging Face or a mirror.
- For Google Play images: at least 10 GB of free disk and 3 GB of free memory, better 4 GB.

Rebroid controls the container engine.
Treat administrator access to Rebroid as root access to this host, and to every other host you add.

## Install

There are three ways:

- **[Quick start](../README.md#quick-start)**: copy the Compose file from the README.
  It covers Android devices, virtual machines, containers and remote desktops, but not connected phones and text recognition.
- **[The full stack](#run-a-tagged-release)**: every service, from published images.
  The rest of this guide describes this one.
- **[From source](#build-from-source)**: the full stack, built on your machine.

Nothing needs configuring.
On the first start Rebroid creates its secrets, a self-signed certificate and an administrator password, and keeps them in Docker volumes.

### Run a tagged release

Download the Compose file of the [latest release](https://github.com/maeek/rebroid/releases/latest) into a folder and set `REBROID_IMAGE_TAG` to the same release.
Put that release in place of `vX.Y.Z`:

```bash
RELEASE=vX.Y.Z
mkdir -p rebroid && cd rebroid
curl -fLo compose.yaml https://raw.githubusercontent.com/maeek/rebroid/$RELEASE/deploy/compose.yaml
echo REBROID_IMAGE_TAG=$RELEASE >> .env
docker compose pull
docker compose up -d --no-build
```

Without `REBROID_IMAGE_TAG`, every `pull` moves to the newest release, including new major versions.
[Image tags](compatibility.md#image-tags) lists the other choices.

To move from the quick start to the full stack, replace `compose.yaml` in the same folder.
Docker Compose names the volumes after the folder, so in another folder Rebroid starts empty.

### Build from source

```bash
git clone https://github.com/maeek/rebroid.git
cd rebroid/deploy
docker compose up -d --build
```

The first build takes a while.
Egress gateways still use the published adapter image.
To build that one too, run `docker compose --profile egress-adapter build`.

### Where settings go

Run every `docker compose` command in the folder of your `compose.yaml`.
The guides call it `deploy`, its name in the repository.

- **`deploy/.env`** holds the settings, one `NAME=value` per line.
  [`.env.example`](../deploy/.env.example) shows the common ones.
- **`deploy/compose.override.yaml`** holds your own changes to the services.
  Compose loads it by itself, unless `.env` sets `COMPOSE_FILE`: then add it to that list, such as `COMPOSE_FILE=compose.yaml:compose.proxy.yaml:compose.override.yaml`.

Run `docker compose up -d` after each change.
If you run published images, use `--no-build` wherever a guide says `--build`: a build replaces the downloaded images under the same names.

### First sign-in

```bash
docker compose exec rebroid cat /app/web-data/initial-admin-password
```

Open `https://localhost:3443` and sign in as `admin`.
From another computer, set up [LAN access](#lan-access) first.
The setup has four steps, and nothing of the last two is saved until you choose **Finish setup**:

1. **Password.** Set a new one or choose **Skip password change**.
   Once `admin` has a new password, Rebroid deletes the file with the first one.
2. **Backup.** To move an instance from another host, drop its backup here.
   A restore replaces the accounts and skips the other steps.
   See [Restore a backup](operations.md#restore-a-backup).
   Otherwise choose **Start without a backup**.
3. **Features.** Choose what Rebroid runs, one or more of the list below.
4. **Settings.** The few that depend on your hardware and your choice, such as the GPU for Android, when unused devices stop, the first apps for containers and the checks over the internet.
   You can change all of them later.

The features are:

- **Android**: virtual Android devices.
  It selects Docker too, which it needs.
  A warning says when the kernel of the server lacks something that Android needs.
  See [ReDroid host checks](#redroid-host-checks).
- **Virtual machines**: machines on this host or on other libvirt hosts, which you add afterwards.
- **Containers**: browsers, apps and Linux desktops in [containers](#containers).
  It selects Docker too.
- **Remote desktops**: your other computers over RDP, VNC or SSH.
- **Docker**: the containers, images, networks and volumes of this host.
  The Docker of [other hosts](#virtual-machine-hosts) needs it too.

An option that is not available says why.
For example, `Docker socket not found at <path>` means that the socket is not mounted into the `rebroid` service, and `the engine is not responding` that Docker or Podman is not running.
**Set up** beside it shows what to add to your Compose setup.
Do that and choose **Check again**.

Rebroid asks this once, and looks for new releases and images over the internet only after you finish.
Change the features later under **Administration → System → Features**.
**Compose file** there shows what a feature needs, as a `compose.override.yaml` that fits the quick start and the full stack.

## HTTPS

The console is on port `3443`, over HTTPS with a self-signed certificate.

### LAN access

Rebroid answers only to `localhost`, `127.0.0.1` and the names you list.
Add the host names and IP addresses browsers use to `deploy/.env`:

```bash
REBROID_TLS_HOSTS=192.168.1.11,rebroid.lan
```

Apply it with `docker compose up -d`.
Other names get `421 Misdirected Request`.
A change to the list creates a new certificate, which you must trust again.

### Trust the certificate

Browsers warn about the self-signed certificate.
To stop that, export it:

```bash
docker compose cp rebroid:/app/web-data/certificates/rebroid-web.crt ./rebroid-web.crt
```

Then add it on each computer that opens Rebroid, and restart the browser.
On Debian or Ubuntu:

```bash
sudo cp rebroid-web.crt /usr/local/share/ca-certificates/rebroid-web.crt
sudo update-ca-certificates
```

On macOS:

```bash
sudo security add-trusted-cert -d -r trustAsRoot -k /Library/Keychains/System.keychain rebroid-web.crt
```

Or put Rebroid behind a reverse proxy with a publicly trusted certificate.

## Reverse proxy

Sign in and change the first password before you open Rebroid to the internet.

Give Rebroid a host name of its own, such as `rebroid.example.com`, at the root path.
Add it to `deploy/.env`:

```bash
REBROID_TLS_HOSTS=rebroid.example.com
```

Then connect the proxy in one of two ways.

**Proxy on the host**, such as nginx or Caddy.
Take [`compose.proxy.yaml`](../deploy/compose.proxy.yaml) from the `deploy` folder of your release and add it in `deploy/.env`.
It publishes the ports of Rebroid on `127.0.0.1` only:

```bash
COMPOSE_FILE=compose.yaml:compose.proxy.yaml
```

Apply it with `docker compose up -d` and forward to `https://127.0.0.1:3443`.
For a proxy on another machine, set `REBROID_PROXY_BIND_ADDRESS` to a private address of this host and let only the proxy reach the port.
With the quick start, leave `COMPOSE_FILE` out and change `3443:3443` in your `compose.yaml` to `127.0.0.1:3443:3443` instead.

**Proxy in a container**, such as Nginx Proxy Manager or Traefik.
Join `rebroid` to the proxy's Docker network in `deploy/compose.override.yaml`, replacing `proxy_network` with the name of that network:

```yaml
services:
  rebroid:
    # With the quick start, write [default, proxy].
    networks: [proxy]
    # Optional: do not publish 3443 on the host.
    ports: !reset []

networks:
  proxy:
    name: proxy_network
    external: true
```

Apply it with `docker compose up -d` and forward to `https://rebroid:3443`.

Your proxy must:

- Connect to Rebroid over HTTPS.
  If it verifies the certificate, trust the exported [certificate](#trust-the-certificate) and verify the name `localhost` or a name in `REBROID_TLS_HOSTS`.
- Pass on the browser's `Host`, `Origin` and `Accept-Encoding` headers, path and query.
- Allow WebSockets and long-lived connections.
- Not buffer, cache or compress responses.
  Rebroid compresses them itself when the browser's `Accept-Encoding` arrives.
  Without it, pages are about three times as large.
- Accept request bodies up to 513 MiB for APK uploads, and of any size under `/backups/transfer/` and `/virtual-machines/transfer/`, for backups and virtual disks.
  On nginx with HTTP/2, also set `client_body_buffer_size 4m;`.
  Its default of 16 KB slows uploads to about 1 MB/s on connections with high latency, such as a VPN.
- Keep the site out of CDN caches, and query strings out of access logs, because some hold short-lived tokens.

Agents of [other hosts](#virtual-machine-hosts) connect through the proxy too, with a WebSocket at `/host-agents/connect`.
Several proxies in a row work.
If the proxy asks for a sign-in of its own, exempt that path.
To let only your hosts connect, limit the path to their addresses.
The screens of [containers](#containers), under `/w/`, need the same exemption: they send no cookies, and Rebroid admits each with a ticket.

For the fastest pages, turn on HTTP/2 for browsers and keep connections to Rebroid open between requests.
The nginx example does both, and Caddy does by default.

### Client addresses

Set `REBROID_TRUSTED_PROXIES` in `deploy/.env` to the proxy's IP address or CIDR, so that sign-in limits and the audit log use the real addresses of clients.
It must be the address **the `rebroid` container sees**.
For a proxy in a container, use the subnet of the proxy's network.
For a proxy on the host, it can be the gateway address of a Docker network.

To find it, set `REBROID_LOG_LEVEL=debug`, run `docker compose up -d`, open the sign-in page and look for `remoteAddress` in the `/login` line of `docker compose logs rebroid`.
Remove the setting afterwards.

The proxy must replace any `X-Forwarded-For` header that arrives from the internet.

### Examples

**nginx:** use [deploy/examples/nginx-reverse-proxy.conf](../deploy/examples/nginx-reverse-proxy.conf).

**Caddy** on the same host, with the Rebroid certificate copied to `/etc/caddy/rebroid-web.crt`:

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

**Nginx Proxy Manager:** add the name to the proxy host, set the scheme to `https`, the forward hostname to `rebroid` and the port to `3443`, and turn on **Websockets Support** and **HTTP/2 Support**.
For HTTP/2, add `client_body_buffer_size 4m;` under **Advanced > Custom Nginx Configuration**.

### WebRTC media

Android screens use WebRTC over UDP when the browser can reach it.
After two failed attempts they continue over HTTPS, which is often less smooth, and try WebRTC again after 30 minutes.
To make WebRTC work from outside:

1. Allow or forward UDP ports `40000` (virtual devices) and `40002` (connected phones) to this host.
2. With `compose.proxy.yaml`, set `REBROID_WEBRTC_BIND_ADDRESS` in `deploy/.env` to the address of this host that receives UDP.
3. If the console's name does not lead to this host, for example behind a CDN, set `DISPLAY_WEBRTC_ICE_HOST` in `deploy/.env` to an IP address or name that does.
   With the quick start, set it under `environment` of the `display-sidecar` service instead.

### Check the proxy

Request `/edge-health` through the proxy and expect `200`.
Then sign in, upload an APK, and open a live screen, a workflow run and a container terminal to confirm that WebSockets work.
If you use containers, open the screen of one as well.

## Updates

Rebroid tells administrators in the sidebar when there is a new release.
It never updates itself.
**Administration → System → Updates** shows your version and the newest one, and has a switch for the automatic checks.
While they are on, Rebroid asks `api.github.com` once a day, and a minute after it starts, for the newest release.
The request says nothing about your installation.
A build from source has no version to compare and does not ask by itself.

To update:

1. Read the upgrade notes of every release between yours and the new one, in the [release notes](https://github.com/maeek/rebroid/releases) or [CHANGELOG.md](../CHANGELOG.md).
   You can skip releases.
2. Take a [backup](operations.md#backups) and keep a copy off the host. v0.7.0 has no backups yet: make a [manual copy](operations.md#manual-copy).
3. Update, as shown below.
4. Check **Administration → System → Health**: every service should be healthy, and **This host** should show the new version.
5. [Update the agents](operations.md#update-an-agent) of your other hosts.

Updates work from v0.7.0 or later.
For earlier versions, install fresh and set up your devices and workflows again.

You cannot go back to an older release: it refuses to start on the databases of a newer one.
To undo an update, go back to the old Compose file and images, and restore the backup you made with them.

**Quick start.** Its images follow the newest release.
Compare your file with the one in the README first: a release may add a service or a volume to it.

```bash
docker compose pull
docker compose up -d
```

**Tagged release.** Download the new Compose file, and change `REBROID_IMAGE_TAG` in `.env` to the same release.
Put it in place of `vX.Y.Z` here too:

```bash
curl -fLo compose.yaml https://raw.githubusercontent.com/maeek/rebroid/vX.Y.Z/deploy/compose.yaml
# set REBROID_IMAGE_TAG=vX.Y.Z in .env
docker compose pull
docker compose up -d --no-build
```

This replaces `compose.yaml`, so [remove services](#remove-a-service) again if you had removed any.
Update `compose.proxy.yaml` and `compose.usb.yaml` too if you use them.

**From source:**

```bash
git pull
docker compose build --pull
docker compose up -d
```

`--pull` also updates the base images, such as Node.js and Alpine.
Without it, a build keeps the copies that are already on the host.

### Offline hosts

On a computer with internet access, [deploy/save-docker-images.sh](../deploy/save-docker-images.sh) builds the Rebroid images and saves them as archives.
It needs a checkout of the repository with its dependencies installed ([setup](../CONTRIBUTING.md#local-development)).
To build with the newest base images, run [deploy/pull-base-images.sh](../deploy/pull-base-images.sh) first.
Set `NO_CACHE=1` for the save script to also install the newest system packages, which takes longer.
To build and save only some images, name them, for example `deploy/save-docker-images.sh rebroid host-agent`.
The load script then loads only those, so the offline host must already have the others.
Copy the `deploy` folder to the offline host, load the archives with [deploy/load-docker-images.sh](../deploy/load-docker-images.sh), and start without building or downloading:

```bash
docker compose up -d --no-build --pull never
```

If you set `REBROID_IMAGE_TAG`, use the same value on both.
The archives go to `deploy/docker-images`, or to the folder you pass to both scripts.
The save script needs a slash in the folder, such as `./images`, to tell it from an image.
The scripts use Docker, or Podman when Docker is missing.
Set `CONTAINER_ENGINE` to choose.
Archives made by older versions must be made again.

The offline host still needs the Android images, the text recognition models and any Google Play packages it uses.
The first Google Play image build also downloads packages for a helper image, which it builds on the host.

## Components

All services of [`deploy/compose.yaml`](../deploy/compose.yaml) start by default.
Only `rebroid` is always needed.

The `docker.sock` mount of `rebroid` is optional too.
Without it, Docker, Android and containers are unavailable, and Rebroid manages virtual machines and other hosts only.

| Service           | What it does                                                                                                           | Without it                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `rebroid`         | The console, and everything that manages machines, workflows and settings.                                             | Required.                                                                                |
| `display-sidecar` | Connects Rebroid to virtual Android devices and shows their screens.                                                   | Virtual devices do not start, and **Health** reports a problem while Android is on.      |
| `stream-relay`    | Shows the screens of [containers](#containers), [remote desktops](#remote-desktops), and RDP of machines on this host. | None of them works. RDP of machines on [other hosts](#virtual-machine-hosts) still does. |
| `firewall-agent`  | Limits what devices and containers can reach.                                                                          | See below.                                                                               |
| `external-adb`    | Connects phones and Android VMs over your network or USB.                                                              | You cannot connect any.                                                                  |
| `ocr-sidecar`     | Reads text on screens for workflows.                                                                                   | Workflows cannot read text. Saves about 1.1 GB of download.                              |

Without `firewall-agent`:

- Devices can reach the internet and your LAN freely.
  Creating one needs the permission **Android devices: Allow the whole internet**, and devices cannot be cloned.
- Devices already set to **Approved destinations only** or **Internet only** do not start until the service is back.
- [Containers](#containers) do not start, unless you let them reach your LAN.
- [Egress gateways](egress-gateways.md) are not available.

`rebroid` starts as root and has the socket of the container engine.
`firewall-agent` runs as root in the host's network, with only `NET_ADMIN` and `NET_RAW`.
The others run without root rights.
`stream-relay` also uses the host's network and opens no port.

Besides the UDP ports for [WebRTC](#webrtc-media), only port `3443` of `rebroid` is published.
Do not publish ports of the other services, and do not attach other containers to the `platform` and `external-adb` networks: `ocr-sidecar` answers there without a password.

`display-sidecar` is limited to 4 GB of memory, 4 CPUs and 4096 processes.
Set other limits in `deploy/compose.override.yaml`.

### Remove a service

Delete the service from `deploy/compose.yaml`, together with the line under `rebroid` that its comment names.
If you use `compose.proxy.yaml`, delete it there too.
Then run:

```bash
docker compose up -d --remove-orphans
```

For `firewall-agent`, `external-adb` and `ocr-sidecar`, **Administration → System → Features** then shows their features as unavailable, and why.
To add a service back, choose **Set up** or **Compose file** beside a feature that needs it, or restore both parts from the `compose.yaml` of your release.
Then run the same command.
Rebroid notices within a minute, or when you choose **Check again** on that page.

## External Android devices

Rebroid can connect phones over USB or your network, and Android VMs by their address.
This needs the [`external-adb`](#components) service, which the quick start does not have: **Compose file** beside the feature shows what to add.

1. Turn on **External devices** under **Administration → System → Features**.
2. For devices on your network, open **Administration → Android → External devices** and choose **Allow network**.
   Enter a range such as `10.20.0.0/24`, or a single address with `/32`.
   **Edit as text** changes the whole list at once.
   Nothing is allowed at first.
3. Add the device under **Machines → New machine → Connect a phone**.
   The [user guide](user-guide.md#external-android-devices) has the steps.

**"Broker network is protected".** Rebroid refuses addresses on the networks of the `external-adb` container itself.
If you attached that container directly to the LAN of your phones, set `EXTERNAL_ADB_DEVICE_INTERFACE` in `deploy/.env` to the name of that network interface inside the container.

**Wireless pairing.** Pairing with a six-digit code works across networks.
Pairing with a QR code needs the phone's mDNS announcements, which usually do not reach a Docker container: use the code, or run an mDNS reflector.

**USB.** Take [`compose.usb.yaml`](../deploy/compose.usb.yaml) from the `deploy` folder of your release.
In `deploy/.env`, add it, list the allowed USB ports as `adb devices -l` shows them on the host, and set the numeric group that may use Android USB devices, which your udev rules decide:

```bash
COMPOSE_FILE=compose.yaml:compose.usb.yaml
EXTERNAL_ADB_USB_PORTS=1-2
EXTERNAL_ADB_USB_GID=1002
```

Apply it with `docker compose up -d`.
Only administrators can add USB devices.

The key your phones trust is in the `external-adb-keys` volume.
If you delete it, every phone must approve a new key.

## Virtual machine hosts

Rebroid runs virtual machines on libvirt hosts: this one, others, or both.
A host needs libvirt 8.0 and QEMU 6.2 or later.
Turn on **Virtual machines** under **Administration → System → Features**, then connect the hosts.
For the others, **Agents** must be on there too, which it is from the start:

- **[This host](#use-the-libvirt-of-the-rebroid-host)**: mount its libvirt directories.
- **[Another host, with an agent](#add-a-host-with-an-agent)** (recommended): a Rebroid container on that host connects to Rebroid.
  It can manage the Docker of the host too, and the host opens no port.
- **[Another host, over SSH](#add-a-host-over-ssh)**: for hosts where the agent cannot run.

Each way gives Rebroid full control of the host's libvirt, which is the same as root access to that host.

### Use the libvirt of the Rebroid host

The Compose file of the quick start has these lines as comments: remove the `#`.
For the full stack, add them to `deploy/compose.override.yaml`.
Then run `docker compose up -d`:

```yaml
services:
  rebroid:
    environment:
      LIBVIRT_LOCAL_HOST_ENABLED: "true"
    volumes:
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
```

The host appears in the list by itself, as **This host**.
Give it another name on its **Settings** page.

To encode the consoles of its machines on a GPU, see [Smooth consoles](#smooth-consoles).

### Add a host with an agent

The host needs Docker and must reach the address you open Rebroid at, directly or through a [reverse proxy](#reverse-proxy).
It can be behind NAT.

1. Open **Administration → Agents**, choose **Add agent** and keep **Agent** selected.
2. Choose what Rebroid manages there: **Virtual machines**, **Docker** and **Containers**, which are the apps and desktops of [workspaces](user-guide.md#workspaces).
   The command gives the agent only what you choose: the libvirt directories, the Docker socket, or both.
   **Containers** needs Docker and starts a second container, the firewall that keeps them away from the host and its network.
   You see only what is turned on in Rebroid.
   While Docker is off there, the agent gets libvirt alone.
   While virtual machines are off, it gets both, so that you can turn them on later.
3. Enter a name and the **Rebroid address**, such as `https://rebroid.example.com` or `https://192.168.1.11:3443`.
   The address of the page is filled in.
   Change it if the host reaches Rebroid at another one, which does not have to be in `REBROID_TLS_HOSTS`.
4. Pick **docker run** or **Compose** and choose **Add agent and copy**.
   On the host, run the command as root, or save the file as `compose.yaml` and run `docker compose up -d`.
   It holds a secret and works once, within an hour.
5. The dialog shows the name and address of the host when its agent connects.
   Check that it is the one you meant.

To add virtual machines, Docker or containers later, see [Operations](operations.md#add-virtual-machines-docker-containers-or-rdp-to-a-host).

The container is named `rebroid-host-agent`.
It keeps its key in a volume, uses the host's network and opens no port.
With **Containers** there is also `rebroid-host-firewall`.
It runs the image of Rebroid itself, may change the firewall rules of the host and talks only to the agent.

Both run as root inside their containers, with few of root's rights, a read-only file system and limits for memory, processes and logs.
The agent still controls the host through libvirt and Docker, so these limits are for faults and not for an attacker who has its key.
Raise `--memory` and `--memory-swap`, or `mem_limit` and `memswap_limit`, if many people watch consoles at once without a GPU: each takes about 60 MB at 1920×1080 and 130 MB at 4K.
The commands keep logs in Docker's `json-file` format.
Change the `--log` options, or `logging`, if your host collects logs in another way.

- **SELinux.** If the agent's log says that the libvirt socket refused access, add `--security-opt label=disable` to the `docker run` command, or `label=disable` to `security_opt` of the service.
- **Docker socket in another place.** If it is not `/var/run/docker.sock`, change the part before the colon in that mount.
- **Podman.** Replace `docker` with `podman` in the command.
  This is not tested yet.
  Remove the `/dev/dri` mount if the host has no GPU, because Podman does not start with a missing directory.
- **No internet on the host.** Load the `host-agent` image from the [archives](#offline-hosts) first, and for **Containers** the `app` image too.

[Operations](operations.md#virtual-machine-hosts) covers updating agents, moving Rebroid and hosts that stay unreachable.

### Add a host over SSH

SSH is for hosts where the agent cannot run.
It reaches the virtual machines of the host only, with these limits:

- **Consoles are slow.** They have no video and no sound.
  Rebroid gets about one picture for each round trip to the host, and every picture is sent without loss.
  Expect a few pictures a second when the host is far away or its upload is slow.
  That is enough to repair a machine, not to work in one.
- **No RDP or connections without an address.** Rebroid cannot find the addresses of machines, so you enter them.
- **No Docker, usage over time or temperatures.**

The host needs an SSH server, `virt-ssh-helper`, which comes with libvirt, and a user who may use libvirt's system socket, usually `root` or a member of the `libvirt` group.

1. Choose **Add agent**, then **SSH**, and enter the host's address, port and user.
   If you know the fingerprint of its host key, enter it under **Advanced**.
2. On the host, run the command Rebroid shows as that user.
   It adds Rebroid's key to `authorized_keys`, limited to libvirt and port forwarding.
3. Choose **I added the key**.
   Rebroid connects by itself.

To move the host to an agent later, choose **Switch to an agent** on its **Settings** page, where you also see what an agent adds.
Its machines keep their owners, tags and notes.
There is no way back to SSH except removing the host and adding it again.

If the host's SSH key changes, Rebroid stops connecting until an administrator chooses **Accept new key** on the host's page.

### Smooth consoles

Rebroid encodes the consoles of virtual machines as H.264 video, so that they stay smooth over slow connections.
It does so on this host and on hosts with an agent, by itself.
The picture becomes exact once it stops moving.
You need:

- A browser that decodes H.264, as current versions of Chrome, Edge, Firefox and Safari do.
- HTTPS, or `localhost`.
  Browsers decode no video on a page over plain HTTP.

Everyone else sees the console without video, as on a [host over SSH](#add-a-host-over-ssh), but without its delay.
The **Exact** quality also goes without video.

**Use a GPU.** Rebroid uses the first AMD or Intel GPU it finds, and the CPU on a server without one.
On the CPU, while a whole screen of 1520×1040 changes, a console takes about two thirds of a core, and nothing while it rests.
The Compose files and commands of Rebroid pass the GPUs to the container.
If yours is older, add these lines and run `docker compose up -d`.
For this host they belong to the `rebroid` service, and for another one to the `rebroid-host-agent` service in the Compose file of the agent:

```yaml
    volumes:
      - /dev/dri:/dev/dri
    device_cgroup_rules: ["c 226:* rw"]
```

An agent that you started with `docker run` takes `-v /dev/dri:/dev/dri --device-cgroup-rule 'c 226:* rw'`.
A container with these lines also starts on a server without a GPU.
To choose another GPU, to use only the CPU or to turn the video off, set [`VM_CONSOLE_VIDEO`](configuration.md#virtual-machines).
When the GPU cannot encode H.264, the CPU does, and the log says why.
Encoding on a GPU is new and has not been tried on a real one yet.
NVIDIA cards are not supported.

### Console sound

The console plays what a machine plays, on this host and on hosts with an agent.
You need:

- A sound card in the machine.
  Turn on **Sound card** when you create it.
  An administrator can add one to an existing machine: on its **Hardware** tab, choose **Add device** and then **Sound card**.
  The change applies after a full shutdown and start.
- HTTPS, or `localhost`, and a current version of Chrome, Edge, Firefox or Safari.

Nothing is installed in the guest.
The sound takes about 100 kbit/s for each viewer while the machine plays something, and nothing while it is silent.
A host whose agent is older than Rebroid has no sound until you [update the agent](operations.md#update-an-agent).

### RDP

A Windows machine, or a Linux guest with a suitable RDP server, can be shown over RDP instead of through its own screen.
It needs nothing installed in the guest.

1. In Windows, sign in through the console and turn on **Settings → System → Remote Desktop**.
   Windows Home does not accept Remote Desktop connections.
2. Check that the guest's firewall allows TCP port 3389 from its host.
   Windows opens the port itself, unless a policy or another firewall blocks it.
3. Open **Console** on the machine's page and choose **RDP**.
   See the [user guide](user-guide.md#rdp).

A Linux guest needs GNOME Remote Desktop in headless single-user mode, because its multi-user mode does not work, or xrdp 0.10.7 or newer, because older versions have known security holes.

**If RDP is slow.** The guest encodes the picture of RDP, not Rebroid, so use the [console](#smooth-consoles) when it is smoother.
How smooth RDP is depends on whether the guest sends H.264:

- **GNOME Remote Desktop** sends it only with a GPU in the guest: an NVIDIA one, or one with Vulkan and VAAPI.
  Most virtual machines have none, and then it uses a format that needs far more bandwidth.
- **xrdp** can send it from the CPU, if its package was built with x264 or OpenH264.
  `xrdp --version` shows `--enable-x264` or `--enable-openh264` then.
- **Your browser** must take it.
  Rebroid does not use H.264 for RDP in Firefox, so use Chrome or Edge.

The connection starts on the host the machine runs on, so only that host must reach the guest.
Machines on this host also need the [`stream-relay`](#components) service.
An agent must run in the host's network, as the command from Rebroid starts it.
If yours does not, [start it again](operations.md#add-virtual-machines-docker-or-rdp-to-a-host).

## Remote desktops

Users can open computers that Rebroid does not manage, over RDP, VNC or SSH.

1. Check that the [`stream-relay`](#components) service runs.
   It makes the connections, from this host's network.
2. Turn on **Remote desktops** under **Administration → System → Features**.
   It is off at first.
3. Under **Administration → Security → Groups**, give the permissions to the people who need them.
   No group has them at first.

Whoever has the permission **Remote desktops: Add and change** can reach every computer that this host can reach, on any port, and learn whether it answers.
Rebroid always refuses its containers, cloud metadata addresses and special ranges.
It refuses this host itself too, except for [SSH if you allow it](#ssh-to-the-rebroid-server).
Containers on a network whose bridge you named yourself (`com.docker.network.bridge.name`) are not recognised.

Computers in the network of another server can be reached [through its agent](operations.md#remote-desktops-through-an-agent).

[Connections of a virtual machine](user-guide.md#more-ways-to-connect) use the same feature.

### SSH to the Rebroid server

To open a terminal on this host, open **Administration → System → Features**, select **SSH to this server** beside **Remote desktops**, turn on **Allow SSH** and check the port.
It is off at first.

- The host needs an SSH server that listens on that port.
- As the address, enter one that other computers reach the host at, such as `192.168.1.10`, or its name.
  `localhost` and addresses of container networks stay refused, and so does every other port of the host.
- It applies to everyone who can use remote desktops.
  They still sign in with an account of the host, so use strong passwords or only keys there.
- Rebroid forwards no ports over SSH, in either direction.
  Whoever has a shell on the host can still start tunnels and connect to Rebroid's internal networks from there, as with any SSH client.
  Give accounts only to people you trust with that.
  Never put such an account in the `docker`, `libvirt`, `lxd` or `sudo` group unless it should control the whole host.
- Turning it off stops new connections, and open sessions stay open.

## Containers

Rebroid can run apps, such as Firefox, LibreOffice and VS Code, and Linux desktops in containers and show their screens in the console.

1. Check that the [`firewall-agent` and `stream-relay`](#components) services run.
   The firewall keeps containers away from Rebroid, this host and your LAN, and they start only while it is available.
2. Turn on **Containers** under **Administration → System → Features**.
   It needs Docker and is off at first.
3. Under **Administration → Security → Groups**, give the people who may use containers their permissions.
   No group has them at first.
4. Under **Administration → Apps and desktops → Workspaces**, add what they can start.
   Users see nothing until there is a [workspace](user-guide.md#workspaces).

Their images come from Docker Hub, and the first start of each on a server downloads 0.5–1.5 GB.
[Settings](configuration.md#containers) limit how many run, how much memory and CPU they use, and whether they reach your LAN.

**On other servers.** Containers also run on servers with an [agent](#add-a-host-with-an-agent) that you added with **Containers**, or [changed](operations.md#add-virtual-machines-docker-containers-or-rdp-to-a-host) to run them.
Each [workspace](user-guide.md#workspaces) says which servers it may use.
The firewall there is always needed, even where `CONTAINER_WORKSPACE_ALLOW_LAN` is on, and egress gateways work on this host only.

## ReDroid host checks

Android devices run in [ReDroid](https://github.com/remote-android/redroid-doc) containers, which use the host's kernel.
If Android stops right after starting, check these.

**Binder.** At least one of these commands must find it:

```bash
grep -w binder /proc/filesystems
ls -l /dev/binder /dev/hwbinder /dev/vndbinder
```

If not, load it, and see the [ReDroid documentation](https://github.com/remote-android/redroid-doc) for your distribution and for loading it at every start:

```bash
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"
```

The [Restricted and Hardened](#android-container-profiles) profiles need the first command to find it.

**Other kernel modules.**

| Module                                                         | Needed for                                                                                                                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ip_tables`, `ip6_tables`, `iptable_filter`, `ip6table_filter` | Keeping apps on a device away from its control port. Without them, devices with the default [profile](#android-container-profiles) fail to start with "Could not block apps on the device from connecting to it". |
| `xt_owner`, `xt_addrtype`                                      | Keeping apps away from the other local ports of the device too. Without them, devices still start, and **Health** shows a warning.                                                                                |
| `loop`                                                         | Android 16, the version of new devices.                                                                                                                                                                           |

Load them now and at every start:

```bash
sudo modprobe -a ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype loop
printf '%s\n' ip_tables ip6_tables iptable_filter ip6table_filter xt_owner xt_addrtype loop | sudo tee /etc/modules-load.d/rebroid.conf
```

If `modprobe` cannot find a module, install the extra kernel modules of your distribution, such as `linux-modules-extra-$(uname -r)` on Ubuntu.
Restart affected devices afterwards.

**Engine.** `docker info` must not list `rootless` under **Security Options**.

**SELinux.** You may need `CONTAINER_SECURITY_OPTS=label=disable` in `deploy/.env`.
[Configuration](configuration.md#android-runtime) lists the other options.

Rebroid is tested with ReDroid images of Android 13 to 16.
Other images may work.

## Android GPU rendering on Linux

Android renders in software by default.
The first setup offers the AMD and Intel GPUs that it finds.
To use the host's GPU later:

1. On the host, find the GPU's render node with `ls -l /dev/dri/renderD*`.
   With several GPUs, `ls -l /dev/dri/by-path` tells them apart.
2. Under **Administration → Android → Defaults → Rendering**, choose **Host GPU**, enter the node, such as `/dev/dri/renderD128`, and save.
3. Stop and start a device to apply it.
   Persistent profiles are kept.
4. Check that Android uses the GPU, for example in the GLES line of `adb shell dumpsys SurfaceFlinger`.
   SwiftShader or llvmpipe there means that it still renders in software.

If Android fails to boot, switch back to **Software**, save, and start the device again.
If a device starts but reports an ADB timeout, choose **Restart display service** under **Administration → Android → Display**, which interrupts open screens, and try again.

## Android container profiles

Android containers need far-reaching access to the host.
Choose how much under **Administration → Android → Defaults → Container security**:

| Profile    | How Android starts                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Privileged | With `--privileged`: every capability, every host device and no AppArmor, SELinux or seccomp confinement.                              |
| Restricted | Without `--privileged`, with the access listed below. This is the default.                                                             |
| Hardened   | Like Restricted, with less access to devices, `/sys` and system calls. Not yet verified with every ReDroid image and container engine. |

A change applies to a device when you stop and start it.
Persistent profiles are kept.
If Android does not finish booting, or stops right away with exit code 0, choose the previous profile, save, and stop and start the device again.

**Administration → Security → Security audit** shows the result of your settings and what the host still exposes.
`REDROID_CONTAINER_PROFILE` and `REDROID_CGROUPNS_MODE` in `deploy/.env` count only until settings are first saved in the console, which happens when you choose what Rebroid runs.
A server that saved **Privileged** before **Restricted** became the default keeps it until you change it there.

No profile makes root in Android harmless to the host: **Restricted** and **Hardened** leave it fewer ways out.
Give accounts only to people you trust with the server.

<details>
<summary><b>What Restricted and Hardened allow</b></summary>

<br>

A **Restricted** container gets only this:

- The capabilities `SYS_ADMIN`, `NET_ADMIN`, `NET_RAW`, `NET_BIND_SERVICE`, `SYS_PTRACE`, `SYS_NICE`, `SYS_RESOURCE`, `IPC_LOCK`, `KILL`, `CHOWN`, `FOWNER`, `FSETID`, `DAC_OVERRIDE`, `DAC_READ_SEARCH`, `SETUID`, `SETGID`, `SETPCAP`, `WAKE_ALARM`, `BLOCK_SUSPEND`, `AUDIT_CONTROL`, `SYSLOG`, `SYS_CHROOT` and `MKNOD`.
- The host's `/sys`, writable, with the file systems mounted beneath it.
- Every character device the container creates, which binder needs.
- The host's loop devices, which Android 16 needs.
  Root in Android can therefore read and change files the host has mounted through a loop device.
- No AppArmor or SELinux confinement, like Privileged.
- `/dev/dma_heap`, `/dev/uinput` and `/dev/fuse` when the host has them, and the devices in `REDROID_DEVICES` and `REDROID_OPTIONAL_DEVICES`.
  The live screen needs `/dev/dma_heap`, which kernels built with `CONFIG_DMABUF_HEAPS` have.

A **Hardened** container gets the same, except:

- Of the character devices, only those of binder and the ones named above.
- The host's `/sys` without the file systems mounted beneath it.
- The engine's default seccomp filter, which also blocks `open_by_handle_at`.

Hardened needs Rebroid on the same host as the container engine.
Otherwise devices do not start with it.
It is not verified with Podman.

With both profiles, Android still changes some kernel settings of the whole host.
Other host devices are not visible in Android: add any it needs with `REDROID_DEVICES`.
**Host GPU** rendering adds its own.

</details>

## Podman

Rootful Podman with Netavark works through its Docker-compatible socket.
Set it in `deploy/.env`:

```bash
CONTAINER_ENGINE_SOCKET=/run/podman/podman.sock
```

and point Compose at it each time you run it:

```bash
DOCKER_HOST=unix:///run/podman/podman.sock docker compose up -d --no-build
```

With the quick start, change the part before the colon in the `docker.sock` mount instead of `.env`.

If SELinux keeps Rebroid from opening the socket, set `security_opt: [label=disable]` on the `rebroid` service in `deploy/compose.override.yaml`.
