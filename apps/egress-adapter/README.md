# Egress adapter

Runs in a VPN container's network namespace and forwards traffic from an egress gateway's network out of the tunnel.
Releases publish the image as `ghcr.io/maeek/rebroid/egress-adapter`; the orchestrator pulls it and runs one adapter per gateway.
Bump the `com.rebroid.egress-adapter.version` label together with `adapterImageVersion` in the orchestrator when the script's interface changes.
It doesn't know which VPN runs: every interface that isn't Docker-managed counts as the tunnel side.
The [operator guide](../../docs/egress-gateways.md) covers setup, and [Egress gateways](../../CONTRIBUTING.md#egress-gateways) in the contributing guide the architecture.

## Image

[`egress-adapter`](egress-adapter) is a POSIX shell script on Alpine with iptables (nft and legacy), iproute2, curl and jq.

- `run` (default) installs the rules and restores them every `CHECK_INTERVAL_SECONDS` (5).
  The rules stay in place when the adapter stops.
  Interfaces are found by `EGRESS_MAC` and `DOCKER_MACS`.
  Each table is rebuilt in one `iptables-restore --noflush` commit, with the backend that holds the VPN's own rules.
  - `REBROID_EGRESS`, first in `FORWARD`, drops traffic from the egress interface to every Docker interface (tunnel fallback and hairpin between devices) and accepts the rest with its replies.
  - `REBROID_EGRESS_OUT`, first in `OUTPUT`, accepts related ICMP out of the egress interface, so path MTU errors reach devices past the VPN's own drop policy.
  - `REBROID_EGRESS_NAT`, first in `POSTROUTING`, masquerades `EGRESS_SUBNET` except out of Docker interfaces.
  - `REBROID_EGRESS_MSS`, first in the mangle table's `FORWARD`, clamps the MSS of devices' SYNs to the path MTU and of servers' SYN-ACKs to the tunnel MTU minus 40.
  - The ip rule `to EGRESS_SUBNET lookup main priority 100` keeps replies to the egress network out of VPN tunnel tables that take all unmarked traffic (wg-quick and gluetun style).
- `/run/egress-adapter/status.json` holds `rules`, `route` (`tunnel`, `docker` or `none`, from `ip route get 1.1.1.1 from EGRESS_HOST_IP iif <egress>`), `replyRoute` (whether `ip route get EGRESS_HOST_IP from 1.1.1.1 iif <tunnel>` leaves through the egress interface), `forwarding` and `checkedAt`.
  `health`, the image's `HEALTHCHECK`, prints it and passes only when it is fresh and all good.
- `routes` prints the main routing table as `ip -4 -j route` JSON.
- `route-apply` adds each route in `ROUTE_ADD` with `ip route add`, which fails rather than replace a route already there, then deletes each in `ROUTE_DELETE`, then flushes routes with protocol `ROUTE_FLUSH_PROTO` when set, and prints the table.
  A route is one `ip route` spec per line: an optional `blackhole`, `unreachable`, `prohibit` or `throw`, the destination, then `via`, `dev`, `proto`, `scope`, `metric`, `src` or `onlink`.
  Specs are validated first; nothing else is passed to `ip`.
- `reconcile` runs one pass and prints the status.
  `exit-ip [url]` prints `{"ip": ..., "country": ...}` from `https://ipinfo.io/json` or the given URL, and refuses while forwarded traffic wouldn't use the tunnel.

`pnpm test:egress-adapter` runs the script against fake `iptables`, `ip` and `curl` commands.

### Attach for me

An OpenVPN tunnel's `0.0.0.0/1` and `128.0.0.0/1` routes cover the subnet of a new egress network, so the engine refuses to attach it.
The orchestrator then runs `routes` and `route-apply` in a short-lived helper container in the VPN container's namespace, with only `NET_ADMIN`:

1. It refuses covering routes with attributes it can't put back exactly (multipath next hops, route metrics such as `mtu`).
2. It adds the covering routes' complement minus the subnet (protocol 211), leaving out any range that already has a route of its own, and deletes the covering routes.
3. It connects the network.
4. It adds back the covering routes that are missing and deletes the protocol 211 routes it added.
   Leftovers of an interrupted attach are merged back the next time.

## Manual verification

Routing devices through an egress gateway depends on the host kernel, the engine's firewall rules and the VPN container's own firewall and routing, none of which the unit tests exercise.
Changes to the adapter's rules, the firewall agent's routing rules, their install and removal order, or the health check require a manual run.
Run it once on each new host OS, engine version and gluetun release too.

Use the [test stack](../../CONTRIBUTING.md#local-development) on a native Linux host with a rootful engine and binder support, never on a host with a Rebroid deployment.
Run a [gluetun](https://github.com/qdm12/gluetun) container with a real VPN account next to it, register it as a gateway, and create two ReDroid devices, each on its own per-app network, both routed through that gateway.
Keep a third device on Direct for comparison.
Record the host OS and kernel, the engine and its version, the firewall adapter the agent picked, the gluetun version and VPN protocol, the ReDroid image, the `rp_filter` values below, and the results.

| Area            | Coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared exit     | Both routed devices show the gateway's exit IP and country in an IP echo site. The Direct device shows the server's. **Test connection** shows the same exit IP.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Local traffic   | ADB, the display stream (WebRTC and WebSocket), APK installs and the terminal work on both routed devices. A routed device reaches a LAN host directly: the uplink capture shows the flow to the LAN host, and nothing about it inside the tunnel.                                                                                                                                                                                                                                                                                                                    |
| DNS             | Record the resolvers Android uses (`getprop \| grep -i dns`, `dumpsys connectivity \| grep -i dns`). Lookups succeed. The uplink, `docker0` and the per-app bridges carry no port 53 traffic from routed devices, including lookups forwarded by Docker's embedded resolver. Queries to the bridge gateway address are dropped.                                                                                                                                                                                                                                       |
| Fail closed     | With continuous lookups and HTTPS requests running on a routed device, separately: stop the VPN through gluetun's control server, delete the tunnel interface in its namespace, stop the gluetun container, delete the host's `152xx` ip rules, delete the `REBROID_FW` jump, and do both of the last two. Only the last case may show device traffic on the uplink, and only until the firewall agent restores its rules; restart the agent to check that. The gateway shows **Tunnel down** or **Container stopped**, and devices recover by themselves afterwards. |
| Reconnect       | Restart the VPN through the control server, `docker restart` gluetun, and recreate it with `docker compose up -d --force-recreate`. Time the gap until devices have internet again; it should be at most the adapter's check interval after gluetun is up. Recreation records a container-replaced audit event, re-attaches the egress network and recreates the adapter.                                                                                                                                                                                             |
| Reply path      | With the egress network attached to an already running gluetun, `ip route get <egress host IP> from 1.1.1.1 iif <tunnel interface>` in gluetun's namespace resolves to the egress interface, not the tunnel. Repeat after a gluetun restart, which may change its ip rules.                                                                                                                                                                                                                                                                                           |
| Tunnel fallback | When the tunnel goes away and gluetun's default route falls back to its Docker interface, the adapter reports `"route": "docker"`, the gateway shows **Tunnel down**, and the uplink capture shows no device traffic.                                                                                                                                                                                                                                                                                                                                                 |
| Path MTU        | A routed device uploads and downloads a file larger than 50 MB through the browser. Record gluetun's `iptables -S OUTPUT` and `iptables -t mangle -S REBROID_EGRESS_MSS`: without the adapter's related ICMP accept and MSS clamp, uploads larger than the tunnel MTU stall.                                                                                                                                                                                                                                                                                          |
| Reverse path    | Record `net.ipv4.conf.{all,default,<egress bridge>}.rp_filter` on a default Ubuntu LTS and a default Debian stable install. Repeat the shared-exit check with `all` and the egress bridge set to `1` (strict). `nstat -az TcpExtIPReversePathFilter` must not grow.                                                                                                                                                                                                                                                                                                   |
| Isolation       | A routed device can't reach the other device's IP, through the gateway or directly. Routed devices have no global IPv6 address, and `REBROID_FW6` counts dropped IPv6 forwards.                                                                                                                                                                                                                                                                                                                                                                                       |
| Restore         | After a host reboot and after a firewall agent restart, the ip rules, gateway tables and drop rules are back before routed devices start. Restart `systemd-networkd` or NetworkManager and the engine, and record whether the ip rules survive and how long devices stay offline.                                                                                                                                                                                                                                                                                     |
| Live switching  | Switch a running device Direct → gateway → a second gateway → Direct while a request loop runs on it (one request every 200 ms). Record the time from **Save** to the first request through the new route, and confirm open connections drop and apps reconnect.                                                                                                                                                                                                                                                                                                      |
| Engines         | Docker with iptables, Docker with its nftables backend, and rootful Podman with netavark. Record which ones route correctly; an engine that can't is reported as unavailable on the Egress gateways page.                                                                                                                                                                                                                                                                                                                                                             |

Useful commands on the host:

```bash
ip rule show | grep -E '^152[0-9]{2}:'
ip route show table all | grep -E 'table 52[0-9]{3}'
iptables -S REBROID_FW; iptables -S REBROID_FW_IN; ip6tables -S REBROID_FW6
sysctl -a 2>/dev/null | grep -E '\.rp_filter'
conntrack -E -s <device IP>
tcpdump -ni <uplink> -w uplink.pcap 'not host <VPN server> and not port 22'
```

Inside the VPN container's namespace, and the adapter's health:

```bash
pid=$(docker inspect -f '{{.State.Pid}}' <vpn container>)
nsenter -t "$pid" -n sh -c 'iptables -S; iptables -t nat -S; ip rule; ip route show table all'
nsenter -t "$pid" -n ip route get 1.1.1.1 from <egress host IP> iif <egress interface>
docker exec <adapter container> cat /run/egress-adapter/status.json
```

**Attach for me** changes a live tunnel's routes, which the unit tests only simulate.
After changing the route helper or its order, run it against a real OpenVPN container that routes every address (for example Surfshark) with containers that use `network_mode: service:<vpn>`, and check that the tunnel stays up, `ip route` inside the namespace is the same before and after apart from the egress network's own route, no protocol 211 routes remain, and the dependents keep their connections.
Check the restart fallback too: every running dependent is restarted, and a failure to restart one is reported.

`conntrack -E` attributes flows to a device before Docker's masquerade hides its address: a routed device's flow must never have the uplink address as its reply destination, except to LAN hosts.
