# Simplified deployment plan

Status: proposal (2026-12-08). Goal: cut the friction of running Rebroid by merging the
services that have no reason to be separate, and making the rest opt-in. The host container
engine stays as it is. Rebroid does not embed its own engine; operators who want isolation run
the whole host in a VM or microVM.

## Decision summary

| Service | Today | After |
| --- | --- | --- |
| web | own container | **merged into `rebroid`** |
| orchestrator | own container | **merged into `rebroid`** |
| edge (nginx) | own container | **merged into `rebroid`** |
| firewall-agent | own image, host network | **same `rebroid` image**, second container, `command: firewall-agent` |
| display-sidecar | own container | unchanged |
| external-adb | always running | **opt-in**, `--profile external-devices` |
| ocr-sidecar | always running | **opt-in**, `--profile ocr` |
| gapps-patcher | job image started by the orchestrator | unchanged |

Default stack: 7 containers → 3. Images: 7 → 4 (`rebroid`, `display-sidecar`, `ocr-sidecar`,
`gapps-patcher`).

## Why this split

- **web, orchestrator and edge** always ship and upgrade together, need no special privileges
  apart from the orchestrator's engine socket, and mostly talk only to each other. Merging them
  removes the `depends_on` health chain, the 30 s shared-secret polling in the web entrypoint
  and the certificate hand-off through a volume subpath.
- **firewall-agent** must run in the host network namespace, so it cannot share the main
  container. It is a small Node app plus iptables/nftables, so it can ship in the same image.
- **display-sidecar** stays separate on purpose. The orchestrator attaches it to every per-app
  network. Merging it would put web and orchestrator on those networks too, change how sidecar
  restarts are detected (container ID / `StartedAt`), require two ADB servers to share one
  network namespace, and trigger the manual ReDroid verification for the scrcpy lifecycle.
  As its own container it costs one Compose entry.
- **external-adb** keeps its isolation (uid 1000, `cap_drop: ALL`, `no-new-privileges`, USB
  passthrough, own network). Only people with real phones need it.
- **ocr-sidecar** is 1.2 GB and only used by workflows that read the screen.
- **gapps-patcher** is an unprivileged on-demand job without root, secrets or the engine socket.

## The `rebroid` image

One Dockerfile at `deploy/Dockerfile`, replacing `apps/orchestrator/Dockerfile`,
`apps/web/Dockerfile`, `apps/firewall-agent/Dockerfile` and `deploy/edge/`.

- **Build stages:** reuse today's stages as they are: orchestrator `pnpm deploy --prod`, web
  Next.js standalone build, firewall-agent build. All three are already on `node:24-alpine`, so
  native modules carry over without a rebuild.
- **Runtime base:** `node:24-alpine` plus `nginx`, `iptables`, `ip6tables`, `nftables`,
  `openssl`, `su-exec`, and s6-overlay (pinned version, checksummed download like scrcpy).
- **Layout:** `/opt/rebroid/{orchestrator,web,firewall-agent,edge}`, state in `/data`, the
  gapps-patcher build context in `/opt/rebroid/gapps-patcher` as today.
- **Entrypoint:** `/init` (s6). Command `firewall-agent` bypasses s6 and `exec`s the agent
  directly, so the second container runs only that process.

### Process tree (s6)

| s6 service | Type | Runs as | Listens | Replaces |
| --- | --- | --- | --- | --- |
| `init-secrets` | oneshot | root | — | secret creation in the orchestrator entrypoint (shared secret, external-adb broker secret) |
| `init-web` | oneshot, after `init-secrets` | root → web user | — | web entrypoint: TLS certificate, NextAuth/MFA secrets, initial admin password |
| `orchestrator` | longrun, after `init-secrets` | `rebroid-orch` + engine socket GID | `127.0.0.1:4100` | orchestrator container |
| `web` | longrun, after `init-web` | `node` | `127.0.0.1:3101` | web container |
| `edge` | longrun, after `init-web` | `rebroid-edge` | `0.0.0.0:3443` | edge container |

- **Socket access:** the orchestrator runs as root today (`user: "0:0"`) because the socket's
  owner varies by host. Instead, `init-secrets` reads the socket's GID, creates a matching
  group and adds only `rebroid-orch` to it. Never `chgrp` the bind-mounted socket. Web and nginx
  cannot use the socket.
- **Shutdown:** s6 forwards SIGTERM to each service. Set `S6_KILL_GRACETIME` and
  Compose `stop_grace_period` long enough for the orchestrator to drain admitted work before
  Stop (runtime invariant).
- **Logs:** each service writes to stdout with a service prefix, so `docker logs rebroid`
  still shows everything and can be filtered per service.
- **Health check:** one container check that hits `127.0.0.1:4100/health/live`,
  `127.0.0.1:3101/login` and `https://127.0.0.1:3443/edge-health`. s6 restarts a crashed
  service without restarting the container.

### Internal wiring

| Setting | Today | After |
| --- | --- | --- |
| `ORCHESTRATOR_API_URL` (web) | `http://orchestrator:4100` | `http://127.0.0.1:4100` |
| `WEB_INTERNAL_URL` (orchestrator) | `http://web:3101` | `http://127.0.0.1:3101` |
| nginx `rebroid_web` / `rebroid_orchestrator` | `web:3101` / `orchestrator:4100` | `127.0.0.1:3101` / `127.0.0.1:4100` |
| nginx `rebroid_display` | `display-sidecar:8000` | unchanged |
| nginx external display | `external-adb:8000` | unchanged; must not fail when the profile is off (see below) |
| `OCR_SIDECAR_BASE_URL` | `http://ocr-sidecar:8100` | unchanged, set only when the `ocr` profile is on |
| `EXTERNAL_ADB_BROKER_URL` | `http://external-adb:8000` | unchanged, set only when the `external-devices` profile is on |
| TLS certificate | written by web, read by edge through a volume subpath | same directory inside one container |

Bind web and orchestrator to `127.0.0.1` so only nginx is reachable from the platform network.
That needs a bind-host setting in the orchestrator (`apps/orchestrator/src/main.ts:81`
hard-codes `0.0.0.0`) and `HOSTNAME=127.0.0.1` for Next.js.

**Display sidecar and the orchestrator's address:** check what the display sidecar and
external-adb call back to, if anything, and whether network policy uses
`NETWORK_POLICY_API_HOST` / `ORCHESTRATOR_API_HOST` to let apps reach the orchestrator. Any
such caller needs the orchestrator reachable on the platform network, in which case it binds
`0.0.0.0:4100` and relies on the edge's `/api/v1` block as today.

## Optional services

- **nginx without external-adb:** nginx resolves `proxy_pass http://external-adb:8000` at
  startup and refuses to start if the name does not resolve. Use a variable upstream with
  Docker's resolver (`resolver 127.0.0.11 valid=10s; set $external_adb external-adb:8000;`) so
  the route returns 502/404 when the profile is off instead of breaking the edge.
- **Orchestrator and web without external-adb or OCR:** verify that external devices and OCR
  steps show as unavailable with a clear message, and that health and the platform services page
  do not report the stack as degraded. Today the orchestrator entrypoint always defaults
  `EXTERNAL_ADB_BROKER_URL`; make it unset unless configured.
- **Platform services page** (`apps/web/src/server/orchestrator/platform/service-containers.ts`)
  maps services to containers by DNS name. Teach it that web, orchestrator and edge share one
  container, and that missing optional containers are "not installed" rather than errors.

## Compose

```yaml
services:
  rebroid:
    image: ghcr.io/maeek/rebroid/rebroid:${REBROID_IMAGE_TAG}
    restart: unless-stopped
    stop_grace_period: 2m
    environment:
      REBROID_PUBLIC_HOSTS:
      REBROID_TLS_HOSTS:
      REBROID_TRUSTED_PROXIES:
      DISPLAY_SIDECAR_AUTO_START: "false"
    ports:
      - "${REBROID_HTTPS_PORT:-3443}:3443"
    volumes:
      - ${CONTAINER_ENGINE_SOCKET:-/var/run/docker.sock}:/var/run/docker.sock
      - rebroid-data:/data
      - shared-secrets:/data/secrets
      - firewall-agent-run:/run/rebroid-firewall
    networks: [platform]

  firewall-agent:
    image: ghcr.io/maeek/rebroid/rebroid:${REBROID_IMAGE_TAG}
    command: firewall-agent
    network_mode: host
    restart: unless-stopped
    cap_add: [NET_ADMIN]
    volumes:
      - firewall-agent-run:/run/rebroid-firewall
      - shared-secrets:/app/secrets:ro

  display-sidecar:            # unchanged
  external-adb:               # unchanged apart from:
    profiles: [external-devices]
  ocr-sidecar:                # unchanged apart from:
    profiles: [ocr]

volumes:
  rebroid-data:        # orchestrator/, web/, uploads/, workflow-secrets/
  shared-secrets:      # read by display-sidecar, external-adb, firewall-agent
  firewall-agent-run:
  external-adb-keys:
```

- `compose.release.yaml`, `compose.proxy.yaml`, `compose.usb.yaml` and `compose.test.yaml` keep
  their roles. `compose.usb.yaml` only applies with the `external-devices` profile.
- Turning on optional services: `COMPOSE_PROFILES=external-devices,ocr` in `.env` or
  `--profile` on the command line. The orchestrator gets the matching URLs from an env var set
  in the same `.env`, or from the profile's own overlay file if that reads better.
- Volumes: `orchestrator-data`, `orchestrator-keys`, `orchestrator-uploads` and `web-data`
  collapse into `rebroid-data`. Whether workflow secret keys stay a separate volume for
  backups is decided with the operations guide.

## Release and tooling

- `deploy/docker-bake.hcl`: targets `rebroid`, `display-sidecar`, `ocr-sidecar`,
  `gapps-patcher`.
- `save-docker-images.sh` / `load-docker-images.sh`: four images; OCR only if requested.
- Reset scripts: update the resource list (container and volume names).
- Delete `apps/orchestrator/Dockerfile`, `apps/web/Dockerfile`,
  `apps/firewall-agent/Dockerfile`, `deploy/edge/`. Keep the app entrypoint logic only where
  local development still uses it; otherwise move it into the s6 oneshots.
- CI: build and smoke-test the `rebroid` image instead of three images.

## Migration for existing installs

Prerelease, so no migration code in the apps. Ship `deploy/migrate-volumes.sh`: dry run by
default, `--execute` copies `orchestrator-data`, `orchestrator-keys`, `orchestrator-uploads`
and `web-data` into the `rebroid-data` layout. It never deletes the old volumes; the guide
tells operators to remove them after checking the new stack. ReDroid containers, per-app
networks, the display sidecar and `shared-secrets` are untouched.

## Phases

1. **App changes, no packaging change.** Orchestrator bind-host setting; optional
   `EXTERNAL_ADB_BROKER_URL`; unavailable states for missing external-adb and OCR; services page
   understands a shared container. The current Compose keeps working.
2. **`rebroid` image.** Dockerfile, s6 tree, nginx config on loopback upstreams with the
   resolver-based external-adb route, `firewall-agent` command.
3. **Compose and release.** New Compose files with profiles, bake file, save/load and reset
   scripts, migration script, CI.
4. **Docs.** `docs/deployment.md` (install, profiles, USB, Podman, offline hosts, updates),
   `docs/configuration.md` (shorter variable list), `docs/operations.md` (logs per service,
   backups, resets, migration), `CONTRIBUTING.md` architecture and local development.

## Verification

- `pnpm check` from the root; e2e suite against the test stack built from the new image.
- Default stack: sign in, create/start/stop/remove a ReDroid app, viewer, terminal, workflow
  events WebSocket, APK upload through the edge size limits, webhook delivery.
- Restricted network policy still installs and recovers (firewall agent from the new image).
- With and without `external-devices` and `ocr` profiles: the edge starts, features show the
  right state, health is not degraded.
- `compose.usb.yaml` with a real phone.
- `docker stop rebroid` during a workflow run: the orchestrator drains within the grace period.
- Kill one s6 service (`s6-svc -r`): only that service restarts.
- Podman rootful.

The display sidecar's ADB/scrcpy lifecycle is not touched, so the manual ReDroid
verification is not required.

## Later

- Let the orchestrator create the display sidecar itself (`DISPLAY_SIDECAR_AUTO_START`, code
  already exists) to drop it from Compose. Downside: `docker compose down` no longer removes
  it. Revisit once this merge has settled.
- Build gapps-patcher as a second target of `deploy/Dockerfile` so all images come from one
  file.

## Open decisions

1. Keep workflow secret keys in their own volume for backups.
2. Optional-service URLs: plain `.env` variables or a small overlay file per profile.
3. Whether the orchestrator must stay reachable on the platform network (see "Internal
   wiring").
