# Docker image consolidation

Status: implemented 2026-12-12 (uncommitted). The app image is named `app` (`deploy/app/Dockerfile`, `rebroid-app <role>`); `compose.yaml` spells each service out without `x-` anchors, and the image's health check probes the role the container started with. Supersedes the container merge and Compose profiles in `single-image-deployment.md` (2026-12-08).

Update 2026-12-12 (later): orchestrator, web and edge now run as one `rebroid` Compose service (app image `all` role; `deploy/app/supervisor.mjs` starts orchestrator as root, then web and nginx as uid 10001 `rebroid`, each after the previous is healthy; any exit stops the container). Web data moved to `/app/web-data`; orchestrator state dirs forced root 0700; nginx upstreams and web/orchestrator URLs use loopback; web (HOSTNAME=127.0.0.1) and orchestrator (ORCHESTRATOR_BIND_HOST=127.0.0.1) listen on loopback only; sidecars default WEB_INTERNAL_URL to `http://rebroid:3102`, an nginx listener forwarding only GET /api/internal/viewer/authorize and no longer depend on the orchestrator (lazy secret read); `rebroid` depends on display-sidecar because nginx resolves it at start. Default deployment: `rebroid` + `display-sidecar` required, three optional services.

Update 2026-12-12: compose.yaml now names images plainly (`ghcr.io/maeek/rebroid/<name>:latest`, no `REBROID_IMAGE_*` variables); `up --build` builds them, `pull` + `up --no-build` runs the newest release, and bake also tags non-prerelease releases `latest`. Review fixes: `RUNTIME_LOGS_DIR` back on the data volume, edge reaches the broker as `external-adb.rebroid.internal` so LAN DNS cannot answer for a removed broker, web waits for a healthy orchestrator, gapps worker Dockerfile avoids `COPY --chmod`. Sections below that mention image variables are superseded.

## Today

Seven published images, seven long-running containers (plus the GApps worker and the ReDroid devices).

| Image | Base | Runs as | Privileges | Why it is separate today |
| --- | --- | --- | --- | --- |
| orchestrator | node:26-alpine | root | Engine socket (host root) | Owns Docker |
| web | node:26-alpine | node (su-exec) | none | Internet-facing Next.js |
| firewall-agent | node:26-alpine | root | host network, `NET_ADMIN` | Needs the host network namespace |
| edge | nginx:alpine | 1000 | none | TLS, routing, rate limits, header scrubbing |
| display-sidecar | node:26-bookworm-slim + Go + Java + scrcpy | 1000, `cap_drop: ALL` | none | glibc `adb`, Go WebRTC bridge, scrcpy pin; also runs `external-adb` |
| ocr-sidecar | python:3.13-slim + Paddle | 10001 | none | Python/Paddle stack, 1.1 GB |
| gapps-patcher | debian:bookworm-slim + JDK | 10001 | none | Throwaway worker the orchestrator starts per build |

## Findings

1. **gapps-patcher does not need publishing.** The orchestrator already ships its build context (`/app/gapps-patcher`) and builds the image on first use when it is missing or has the wrong `com.rebroid.gapps-patcher.version` label (`container-image-gapps-worker.service.ts`). The release overlay only renames the image it builds. The docs tell people to pull it; nobody does (0 downloads). Dropping it from the release costs a one-off local build of a few minutes the first time someone builds a Google Play image.
2. **edge is 6 KB of config wrapped in an image.** It is stock nginx plus a template, three snippets and an entrypoint that validates hosts and trusted proxies. It does not need its own image. The config is a cross-service routing table (web, orchestrator WebSocket and terminal, display, external display), so it belongs with whatever ships those services, not split per service.
3. **orchestrator, web, firewall-agent and edge are all Alpine, all built from this monorepo, all released in lockstep.** Three of them already share a base image. They can be one image with several roles, while keeping one container per role.
4. **The web/orchestrator container boundary is weaker than it looks.** The orchestrator trusts permissions the web service asserts with the shared secret (for example a missing `x-rebroid-image-access` header means `admin`), and an admin can build images and start privileged containers. A web RCE is already close to host root. The split still adds defense in depth: the web process never sees the engine socket, workflow secrets or orchestrator data, and needs to drive the orchestrator API to get further.
5. **display-sidecar should stay separate**, as you suspected. It needs glibc (`adb` from the scrcpy release), a Go build, a Java build and the scrcpy pin. It has its own smoke-test workflow (`scrcpy-update.yml`) and a protected lifecycle that needs manual verification. Folding it in would move the whole app image to Debian and tie every app change to the scrcpy smoke test.
6. **ocr-sidecar is the heaviest image and optional.** OCR is already gated by `feature.ocr`, and the orchestrator reports it as unsupported when `OCR_SIDECAR_BASE_URL` is empty. Nothing tells an operator they can leave out the 1.1 GB image.
7. **The release overlay gets in the way of removing a service.** `compose.release.yaml` redefines every service with only an `image:`. If someone deletes `firewall-agent` from `compose.yaml`, the overlay recreates it with no host network, capabilities or volumes. The base file can name the images through variables instead, which removes the overlay.

## Proposal

Go from seven published images to three. The default `compose.yaml` keeps all seven containers, so everything Rebroid can run is visible in one file. Two of them are marked optional with inline comments, and the docs explain what each one is for and what you lose without it. No Compose profiles, `.env` switches or extra overlays.

| Image | Containers | Required? |
| --- | --- | --- |
| `rebroid` | `orchestrator`, `web`, `edge` | required |
| `rebroid` | `firewall-agent` | optional: per-device outbound rules |
| `display-sidecar` | `display-sidecar` | required: screens of virtual devices |
| `display-sidecar` | `external-adb` | optional: USB and network phones, VMs |
| `ocr-sidecar` | `ocr-sidecar` | optional: OCR in workflows |

One image, two containers, for the display: `display-sidecar` and `external-adb` stay separate containers with different networks, secrets and devices. See [Display sidecar and external-adb](#display-sidecar-and-external-adb).

`gapps-patcher` stays as source in the `rebroid` image and is built on demand, as it is today when missing.

### 1. One `rebroid` app image with roles

- One Dockerfile (for example `deploy/rebroid/Dockerfile` or `apps/Dockerfile`) with parallel BuildKit stages: `orchestrator-build`, `web-build`, `firewall-agent-build`, and a final `node:26-alpine` stage that copies each output into `/app/<role>` and adds `nginx`, `iptables`, `ip6tables`, `nftables`, `openssl`, `su-exec`. A web-only change rebuilds only the web stage and the final copy.
- One entrypoint, `rebroid <role>`, dispatching to the existing per-role scripts (orchestrator secrets, web TLS and secrets, edge config rendering, firewall agent). The scripts barely change.
- Each compose service uses the same image with its own `command`, `user`, capabilities, network mode, volumes and `healthcheck` (health checks move from the Dockerfiles into compose, because one image cannot carry four).
- edge becomes `nginx` from Alpine's package inside this image, with the template and snippets copied from `deploy/edge/`. Pin the package version; it gets Alpine security updates with the base.
- The firewall agent keeps its own container and becomes optional. See [Firewall agent](#firewall-agent).

Rough size: one image of about 550–650 MB uncompressed instead of four totalling about 940 MB. Disk savings on a host are smaller, because the Node base layer was already shared. The real gains are one build, one tag, one SBOM/scan, one thing to pin and document.

### 2. Optional services: one rule, stated in the file

An optional service is wired into the orchestrator by **one environment line** that points at it. To leave the service out, delete its service block and that line. The orchestrator then reports the feature as unsupported ("not installed"), not broken.

| Optional service | Orchestrator line | Feature | Without it |
| --- | --- | --- | --- |
| `ocr-sidecar` | `OCR_SIDECAR_BASE_URL` | `feature.ocr` | Workflows cannot read text on screen. Saves a 1.1 GB image. |
| `firewall-agent` | `FIREWALL_AGENT_SOCKET` | `feature.firewall` | Devices have unrestricted outbound access, including your LAN. No root host-network container. |
| `external-adb` | `EXTERNAL_ADB_BROKER_URL` | `feature.external-devices` | No USB or network phones and VMs. No container that reaches your LAN or USB. |

OCR already works this way. `external-adb` almost does: support is derived from `EXTERNAL_ADB_BROKER_URL`, but the orchestrator entrypoint fills in a default, which moves into `compose.yaml`. The firewall needs one change: `FIREWALL_AGENT_SOCKET` loses its built-in default, so a missing line means "not installed". Its volumes on the orchestrator (`firewall-agent-run`, `firewall-agent-secrets`) are harmless when the agent is gone and can stay.

Sketch of `deploy/compose.yaml`:

```yaml
# Rebroid services. Every service below runs by default.
# Services marked OPTIONAL can be removed: delete the service block and the
# orchestrator environment line named in its comment.
# See docs/deployment.md#components.

x-rebroid-image: &rebroid-image
  image: ${REBROID_IMAGE_PREFIX:-localhost/rebroid}/rebroid:${REBROID_IMAGE_TAG:-local}
  build: { context: .., dockerfile: deploy/rebroid/Dockerfile }

services:
  orchestrator:
    <<: *rebroid-image
    command: [orchestrator]
    # Root and the engine socket: it creates and manages the Android containers.
    user: "0:0"
    environment:
      WEB_INTERNAL_URL: http://web:3101
      # OPTIONAL services: delete a line together with its service.
      OCR_SIDECAR_BASE_URL: http://ocr-sidecar:8100
      FIREWALL_AGENT_SOCKET: /run/rebroid-firewall/agent.sock
    ...

  # OPTIONAL: per-device outbound firewall. Runs as root in the host network
  # with NET_ADMIN, because device traffic is filtered where the host routes it.
  # Without it, devices can reach the internet and your LAN freely.
  # To remove: delete this service and FIREWALL_AGENT_SOCKET above.
  firewall-agent:
    <<: *rebroid-image
    command: [firewall-agent]
    network_mode: host
    cap_add: [NET_ADMIN]
    ...

  # OPTIONAL: reads text on the device screen for workflows (about 1.1 GB).
  # To remove: delete this service and OCR_SIDECAR_BASE_URL above.
  ocr-sidecar:
    image: ${REBROID_IMAGE_PREFIX:-localhost/rebroid}/ocr-sidecar:${REBROID_IMAGE_TAG:-local}
    ...
```

Because the image names come from variables in the base file, `compose.release.yaml` goes away. A release becomes:

```bash
export REBROID_IMAGE_TAG=v0.2.0
docker compose -f deploy/compose.yaml pull
docker compose -f deploy/compose.yaml up -d --no-build
```

`compose.proxy.yaml` and `compose.usb.yaml` only touch required services and stay. `compose.test.yaml` is for contributors and keeps the full stack.

Docs: a **Components** section in `docs/deployment.md` with the table above (every service, what it does, its privileges, required or optional, what you lose without it, how to remove it). The requirements list moves "a host firewall Rebroid can manage" under the firewall agent. `docs/operations.md`'s service list links to it.

### 3. Stop publishing gapps-patcher

Remove it from the bake matrix, `GAPPS_PATCHER_IMAGE` from the release overlay and the pull step from `docs/deployment.md`. Optionally have the orchestrator log "Building the Google Play patch worker (first use)" so the wait is explained.

## Display sidecar and external-adb

Both run the `display-sidecar` image (`EXTERNAL_ADB_ENABLED` picks the role), and both must stay **separate containers**, from each other and from the app containers. The image stays separate for the build reasons in finding 5. The containers stay separate because of what each one is connected to.

### display-sidecar: joined to every device network

The orchestrator attaches the `display-sidecar` container to each device's network when it starts a device (`ensureSidecarOnNetwork`) and detaches it afterwards. That container is therefore reachable from every ReDroid container, and ReDroid containers are privileged, so treat their traffic as hostile.

- In the orchestrator container, every device could reach a process holding the engine socket.
- In the web or edge container, every device could reach the web app's internal ports and its secrets.
- Today it runs as UID 1000 with `cap_drop: ALL` and `no-new-privileges`, holds only its own copy of the service secret, and has no engine socket, data volumes or LAN-facing role. That is the right shape for the one container devices can reach.

### external-adb: reaches the outside world

`external-adb` connects to phones and VMs over TCP on your LAN, and to USB phones through `/dev/bus/usb` (`compose.usb.yaml`). It holds the ADB private keys that physical phones trust (`external-adb-keys`).

- It is only on the `external-adb` network, which it shares with the orchestrator, web and edge because they call it. It is not on `rebroid-platform` or any device network, so if a phone or a hostile LAN peer compromises it, it cannot reach ReDroid devices, the display sidecar or OCR.
- It mounts only the broker secret (`shared-secrets/external-adb`), not the shared service secret, so it cannot call the orchestrator or web internal APIs it can see on that network.
- Its broker refuses addresses on the container's own networks, so it cannot be pointed back at Rebroid services (`broker-network.ts`).
- USB access (`device_cgroup_rules`, `group_add`) goes only to this container.

Merging it into `display-sidecar` would put LAN reach, USB, the phones' trusted keys and every device network into one container. Keep them apart.

### Making external-adb optional

Many installs only run virtual devices, and `external-adb` is the container that reaches your LAN and USB, so it fits the optional list. Three things need changing:

1. **edge**: nginx resolves `proxy_pass http://external-adb:8000` at start-up and fails if the name does not exist, which is why edge `depends_on` it. Use a variable upstream with a `resolver` taken from `/etc/resolv.conf` by the edge entrypoint (Docker's embedded DNS is `127.0.0.11`; Podman's aardvark-dns is the network gateway). A missing service then gives a 502 on `/external-display/` only. Drop the `depends_on`.
2. **orchestrator**: move the `EXTERNAL_ADB_BROKER_URL` default from the entrypoint into `compose.yaml`, so deleting the line marks `feature.external-devices` unsupported.
3. **web**: its entrypoint waits for the broker secret and exits if it is missing. The orchestrator keeps creating that file, so this keeps working, but read it only when external devices are configured.

## Firewall agent

### Why it needs the host network

A device's outbound traffic leaves its ReDroid container through a bridge and is routed by the host kernel. The filter has to sit where that routing happens: the `FORWARD` / `DOCKER-USER` chains or an nftables `forward` hook in the **host** network namespace. A container on its own network only sees its own empty tables, so the agent needs `network_mode: host`, plus `NET_ADMIN` to change rules, and root to run `iptables`/`nft`.

Filtering inside each device instead does not work: ReDroid containers are privileged, so root in Android (a rooted image, or an app that gains root) could flush the rules. The point is that enforcement sits outside the device's reach.

What it does **not** need: the engine socket, the host filesystem, any published port (it listens on a Unix socket in a shared volume), or any secret besides its own copy of the service secret. Its API accepts only validated per-device policies.

### Privileges are per container, not per image

`network_mode`, `cap_add`, `user` and volumes come from the Compose service, not the image. Running the agent from the shared `rebroid` image does not give it the engine socket, and does not give the orchestrator or web host networking or `NET_ADMIN`. Sharing the image only means the privileged container carries code it never runs (web, nginx, orchestrator). That code is dormant, but it shows up in CVE scans of a root container. If you would rather audit a minimal image for the one host-network container, keep `firewall-agent` as a fourth, small image. Recommendation: share the image; the dormant code has no entry point.

### It cannot merge into the orchestrator container

The orchestrator would need `network_mode: host`, which takes it off the Compose networks it uses to reach web, the display sidecar, external-adb and OCR by name. It would also put a network-facing process with the engine socket into the host network namespace. Keep two containers.

### What it adds to the stack

The orchestrator already holds the engine socket, which is host root. The agent therefore does not raise the most the stack as a whole can do; it lets the orchestrator stay off the host network. What it does add, from an operator's point of view, is a second root container, in the host network namespace. Someone who does not need per-device egress rules should be able to leave it out.

### Optional, included by default

The product already handles a missing firewall: `feature.firewall` with `disablePolicy: block_new`. When it is off or unsupported, restricted networking cannot be enforced, restricted devices do not start, and the web service creates new devices as unrestricted only for users with `applications:use-internet`. Support is derived from `app.firewallAgent.socketPath`.

- Remove the built-in default for `FIREWALL_AGENT_SOCKET`; `compose.yaml` sets it explicitly (see [step 2](#2-optional-services-one-rule-stated-in-the-file)). No line, no agent: the feature is unsupported.
- The orchestrator entrypoint publishes the agent's secret only when the agent is configured.
- The Firewall page and health say "not installed" and link to the docs, instead of reporting an unreachable agent.
- Keep fail-closed behaviour when the line is present but the agent is unreachable: restricted devices refuse to start.
- The dev launcher, which already runs without enforcement, simply does not set the variable.

Default install privilege summary after the change:

| Container | Runs as | Extra privileges | Needed for |
| --- | --- | --- | --- |
| orchestrator | root | engine socket | always |
| firewall-agent | root | host network, `NET_ADMIN` | per-device egress rules (default on, can be left out) |
| web, edge, display-sidecar | non-root | none (`cap_drop: ALL` on display-sidecar) | always |
| external-adb | non-root, `cap_drop: ALL` | LAN reach; USB devices with `compose.usb.yaml` | external phones and VMs (default on, can be left out) |
| ocr-sidecar | non-root | none | OCR in workflows (default on, can be left out) |

### Not recommended: orchestrator starts the agent itself

The orchestrator could create the agent container through the engine socket when `feature.firewall` is switched on, as it does for the GApps worker. One switch would then control both. But a root host-network container would no longer appear in the Compose file, which makes the privileges harder for an operator to see and review. Keep it explicit in Compose.

### Longer term: no host firewall at all

Restricted devices could sit on `internal: true` networks, which the engine itself cuts off from outside traffic, with allowlisted CIDRs routed through a small egress container that has `NET_ADMIN` only in its own namespace. Root in a device could not get around it, because the internal network has no other way out. That would remove the host-network container entirely. It changes device networking, DNS, the display sidecar's access to devices, and Podman support, so it is a separate design, not part of this consolidation.

## Options considered

### orchestrator + web in one container

Rejected, keep them as two containers from one image. Merging them puts the internet-facing Next.js process in the container that holds the engine socket, workflow secrets and orchestrator data, one local privilege escalation from host root. It also needs a process supervisor, couples restarts and health, and mixes logs. Finding 4 means the security cost is smaller than it first looks, but the gain is only one fewer container; the image count win comes from step 1 either way.

### web + edge in one container

Possible later. Both are unprivileged and edge already reads web's certificate volume, so merging would drop the certificate subpath mount and the health dependency. It needs a small supervisor (two processes, exit when either exits). Worth doing only if the container count still feels too high after step 1.

### Stock `nginx` image with mounted config

Viable, because releases already run from a checkout of the tag: mount `deploy/edge/` into `nginx:alpine` and run the validation script from `/docker-entrypoint.d/`. It removes our edge image too, but leaves a separate image to pin and update, and the config can drift from the image when someone edits the checkout. Shipping nginx in the `rebroid` image avoids both.

### Fold display-sidecar into the app image

Rejected for now (finding 5). Revisit only if the app image moves to Debian for another reason.

### Replace the Python OCR stack with Node (ONNX Runtime + PaddleOCR ONNX models)

Would remove the third image and the Python toolchain, but it is a separate project with accuracy and CPU trade-offs to measure. Out of scope here.

### Compose profiles or `.env` switches for optional services

Rejected. Profiles hide services from someone reading `compose.yaml`, only add services (so "on by default" needs `COMPOSE_PROFILES` in a `.env` file), and must be passed on every command. One annotated file plus a Components section in the docs is easier to read and review.

### Orchestrator starts optional services on demand

Rejected for the same reason as for the firewall agent: services, and especially privileged ones, should be visible in `compose.yaml`.

### display-sidecar or external-adb merged into another container

Rejected. See [Display sidecar and external-adb](#display-sidecar-and-external-adb).

## Migration checklist

- [ ] New app Dockerfile and `rebroid` entrypoint; move per-role scripts; delete the four old Dockerfiles and `deploy/edge/Dockerfile`.
- [ ] `deploy/compose.yaml`: four services on one `build`/`image` anchor, per-service `command`, `user`, `healthcheck`; image names from `REBROID_IMAGE_PREFIX`/`REBROID_IMAGE_TAG`; header comment and OPTIONAL comments. Delete `compose.release.yaml`; update `compose.test.yaml`.
- [ ] `deploy/docker-bake.hcl` matrix: `rebroid`, `display-sidecar`, `ocr-sidecar`; update `image-builds.mjs`, `save-docker-images.sh`, `load-docker-images.sh` and the Compose wiring check.
- [ ] `publish-images.yml` step name ("all seven images").
- [ ] Orchestrator config: `GAPPS_PATCHER_IMAGE` default stays local; release overlay stops setting it.
- [ ] external-adb optional: edge variable upstream and `resolver` from `/etc/resolv.conf`, no `depends_on`; `EXTERNAL_ADB_BROKER_URL` default moves to `compose.yaml`; web reads the broker secret only when configured.
- [ ] Orchestrator: no default for `FIREWALL_AGENT_SOCKET`; entrypoint publishes the agent secret only when it is set; "not installed" wording on the Firewall page and in health for both optional services.
- [ ] Docs: Components section in `docs/deployment.md` (required/optional, privileges, how to remove), release commands without the overlay, Google Play worker note, requirements list; `docs/operations.md` service list; `docs/configuration.md` for `FIREWALL_AGENT_SOCKET`; `CONTRIBUTING.md` architecture section.
- [ ] Old GHCR packages: keep the existing tags for old releases; stop pushing new ones (`edge`, `web`, `orchestrator`, `firewall-agent`, `gapps-patcher`).
- [ ] Verify on the test stack: sign-in, live display, external display, workflow events WebSocket, container terminal, uploads at the size limits, firewall enforcement, Google Play build from a clean engine. Then remove `firewall-agent`, `external-adb` and `ocr-sidecar` as the docs describe and check that the stack starts, virtual device screens still work, and the three features show "not installed". Run on Docker and Podman (the nginx resolver differs).

## Open questions

- Image name: `rebroid` or `app`? (`ghcr.io/maeek/rebroid/rebroid` repeats itself; `ghcr.io/maeek/rebroid/app` reads better.)
- Is one fewer container (web + edge) worth a supervisor, or is image consolidation enough?
- Firewall agent: share the app image, or keep a minimal fourth image for the one host-network container?
