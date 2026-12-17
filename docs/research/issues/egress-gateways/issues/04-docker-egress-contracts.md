# 04 Docker module: egress networks, adapter and fixed device IPs

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Module changes: Docker module). Design: ../design-notes.md (Docker resources, Egress adapter).

## What to build

In `apps/orchestrator/src/docker/**` only (new contracts under `docker/contracts/`, bound with tokens and
`useExisting`, exported from `DockerModule`):

- Per-app device networks: `EnableIPv6: false`, pinned subnet with `IPRange` upper half; a way to get the
  device's fixed IP for a pinned network (null for legacy unpinned networks); device container creation
  accepts an optional fixed IPv4 (`EndpointsConfig[...].IPAMConfig.IPv4Address`) and sets IPv6 off.
- `DOCKER_EGRESS_NETWORKS` port: create/remove an egress network (IPv6 off, bridge name option, pinned
  subnet), attach/detach a container with a fixed IP, get a network's bridge interface, inspect a
  container's Docker-managed interfaces (`{ networkName, mac, ip }[]`), find a container by name, list
  candidate containers (running, not Rebroid-managed), watch engine events for a container name (start,
  die, destroy, create, network connect/disconnect) with an unsubscribe.
- `DOCKER_EGRESS_ADAPTER` port: build the adapter image from source on first use (mirror the gapps-patcher
  worker image build), run it in a container's network namespace with the design-notes flags, remove it,
  read its health (`State.Health` + status file via exec), and exec `exit-ip`.
- Host capability: report whether bridge networking is available (rootful engine with the bridge driver,
  bridge interface resolvable) with a reason string.

## Acceptance criteria

- [ ] Specs with fake engine calls cover: pinned network create (IPv6 off, IPRange), fixed IP selection,
      egress network create/remove, attach with fixed IP, interface inspection, adapter run flags (no
      mounts, no socket, caps, network mode), event filter by name, candidate filtering.
- [ ] Existing docker specs stay green; `pnpm --filter rebroid-orchestrator test`, lint, typecheck pass.

Note: keep long-running work (image build, exec, health polling) outside `engine.mutate`; see design-notes "Coordinator constraints".

## Answer

Branch `worktree-agent-afc1e58e5ba3f5958`, commit `af2c233d`.

Built (all under `apps/orchestrator/src/docker/**` plus the noted shared files):

- Per-app device networks are created pinned: probe create without IPAM, read the allocation, remove, re-create with
  `EnableIPv6: false` and `IPAM.Config = [{ Subnet, Gateway, IPRange: upper half }]`; up to 3 attempts on pool conflicts
  (`networks/utils/create-pinned-network.ts`, math in `networks/utils/pinned-subnet.ts`). Existing networks are never
  re-pinned (stopped containers reference them).
- `DockerNetworkRuntimePort.getDeviceFixedIp(applicationId, networkName)`: first host after the gateway on a pinned
  network, null for legacy/missing networks; throws for a network another app owns.
- `ApplicationContainerSpec.networkIpv4?` -> `EndpointsConfig[net].IPAMConfig.IPv4Address`; `disableIpv6?` ->
  `Sysctls net.ipv6.conf.{all,default}.disable_ipv6=1` (separate flag so the caller decides; a kernel booted with
  `ipv6.disable=1` would reject the sysctl). Reuse with `requireMatchingConfiguration` refuses a different fixed IP.
- `DOCKER_EGRESS_NETWORKS` (`contracts/docker-egress-networks.port.ts`), `DOCKER_EGRESS_ADAPTER`
  (`contracts/docker-egress-adapter.port.ts`), `HOST_BRIDGE_NETWORKING` (`device-runtime/contracts/runtime-host-capabilities.port.ts`),
  implemented in `docker/egress/` and exported from `DockerModule` through `DockerEgressModule`.
- Config `app.egressAdapter.{image,buildContext}` (`EGRESS_ADAPTER_IMAGE`, `EGRESS_ADAPTER_BUILD_CONTEXT`; default
  context `/app/egress-adapter`, dev `../egress-adapter`). `EGRESS_EXIT_IP_URL` is not added here: `testExitIp` takes the URL.

Decisions / deviations:

- Adapter image staleness uses the label `com.rebroid.egress-adapter.version="1"` (like gapps-patcher). Ticket 03's
  Dockerfile must set it, otherwise the image is rebuilt once per orchestrator process.
- Adapter tmpfs: `/run`, `/run/egress-adapter` and `/tmp` (iptables may take `/run/xtables.lock` on a read-only root).
  `RestartPolicy: no`, 64 MiB, 64 pids, `no-new-privileges`.
- Bridge interface: `Options['com.docker.network.bridge.name']`, then Podman `network_interface`, then `br-<id[:12]>`
  only when the engine is Docker (from `/version` Components); otherwise null.
- Candidate containers exclude `com.rebroid.managed=true`, the orchestrator itself, Rebroid service images
  (`rebroid/{app,display-sidecar,ocr-sidecar,egress-adapter,gapps-patcher}`) and host/none/`container:` network modes.
- Event watch emits `resync` on every (re)subscription and for unreadable events; network events are matched by the
  container ids seen for the name.
- Host capability also reports Docker Desktop as unavailable.
