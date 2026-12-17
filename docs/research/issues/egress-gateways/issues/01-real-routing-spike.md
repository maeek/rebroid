# 01 Real-routing spike and manual checklist

Status: resolved
Type: prototype
Blocked by: none

Spec: ../spec.md (Testing seam 4). Design: ../design-notes.md.

## What to build

Run as much of the real-routing spike as this machine allows without touching the host firewall, the
container engine configuration or the user's stack: an isolated network-namespace lab inside one
privileged container (local image `localhost/rebroid/firewall-agent:local`, which has `ip`, `iptables`,
`nft`). Emulate host, two device bridges, an egress bridge and a "VPN" namespace with a tunnel-like
interface, apply the rules from design-notes.md by hand, and check: shared exit, local traffic stays
direct, unreachable fallback when the gateway goes away, adapter drop when the "tunnel" falls back to the
Docker interface, rule restore, rp_filter behaviour, device-to-device isolation.

Write the full manual checklist (real gluetun, real ReDroid, packet capture on the uplink, Ubuntu and
Debian rp_filter defaults, live-switch timing) in `apps/egress-adapter/README.md` in the style of
`apps/display-sidecar/README.md#protected-scrcpy-lifecycle`.

## Acceptance criteria

- [ ] Lab results recorded under `## Comments` here; any contradiction with the spec is written into the spec.
- [ ] Manual checklist committed; the spec's `## Comments` says the real spike is still owed and on what host.

## Comments

### Lab results (2026-12-13)

Isolated lab: one throwaway `podman run --rm --privileged --network none` container from
`localhost/rebroid/firewall-agent:local` on the `rebroid-rosetta` podman machine (kernel
7.2.7-200.fc44.aarch64, amd64 userland under Rosetta). Namespaces with `unshare -n` + `nsenter`
(busybox has no `ip netns`), veths and bridges with busybox `ip`. Topology: host netns with
`rbdev1`/`rbdev2` (one device netns each), `rbeg0` (egress bridge, "vpn" netns `eth1`), `docker0`
(vpn `eth0`), `uplink0` to a LAN router netns (also a LAN host and LAN resolver at .20) that
masquerades to an "internet" netns; vpn `tun0` (MTU 1420) is a veth straight to the internet netns.
Docker emulated with iptables-nft: FORWARD policy DROP, DOCKER-USER, isolation stage 1/2, per-bridge
accepts and MASQUERADE. gluetun emulated: INPUT/OUTPUT/FORWARD policy DROP, related/established
accepts, OUTPUT to tun0 and its startup subnet. Host rules, routes and the adapter applied by hand
from design-notes.md (dev1 Unrestricted, dev2 Internet only). Counters via iptables rules in the
router and internet netns (no tcpdump in the image). Busybox `ip` rejects table ids above 255, so
the lab used table 52 for 52000. Scripts and logs (ephemeral):
`/private/tmp/claude-501/s/373526842135/scratchpad/egress-lab/` (`lab.sh`, `lib.sh`, `adapter.sh`,
`run3.log`, `run-extra.log`).

Confirmed as designed (52 checks passed):
- Shared exit: both devices' ping/TCP exit through the tunnel with the vpn's address; nothing reaches
  the internet via the server uplink; the router forwards nothing.
- Local stays direct: LAN host reached via the uplink, host to device (ADB-like TCP) and device to its
  bridge gateway work, nothing forwarded by the vpn; dev2's existing RB_APP chain still rejects LAN.
- DNS: public resolver reached through the tunnel only; LAN resolver got nothing (RB_EG drop); queries to
  the bridge gateway dropped by REBROID_FW_IN.
- Device to device: blocked by Docker isolation after RB_EG's local RETURN; a forced hairpin through
  the gateway is dropped by the adapter (`-i eth1 -o eth1`).
- Tunnel fallback: vpn default via eth0 -> adapter drops `-i eth1 -o eth0`, health `route: docker`;
  no default -> `none`; uplink carries nothing.
- Gateway gone: vpn container stopped (veth leaves the bridge) -> the via route stays selected
  (bridge without carrier), packets die on ARP, nothing on the uplink. Egress bridge deleted -> the
  kernel deletes the via route and the unreachable default answers (`Host is unreachable`).
- Host rules: ip rules removed with iptables kept -> RB_EG drop counted, uplink empty. iptables
  removed with routes kept -> Docker isolation drops rbdev1->rbeg0 (would pass on Podman, still
  through the gateway). Both removed -> direct leak until the agent restores (expected, layer 4).
- Adapter restore loop: after a gluetun-style flush/rewrite of filter and nat, rules were back within
  the check interval (0.14 s after the rewrite with a 1 s loop; up to 5 s with the default);
  nothing on the uplink in between. A nat-only flush is restored too.
- A new netns inherits `ip_forward=1` (lab and an unprivileged podman container).
- Live switching: Direct -> gateway rule apply 0.28 s (busybox, one process per command), first new
  flow 0.30 s after the start. A long-running ICMP session lost one packet each way and continued via
  the new route: the kernel kills a masqueraded conntrack entry whose output interface changed, so
  no stale-NAT flows. TCP sessions change public source and drop, as the spec says.

Contradictions and gaps:
1. rp_filter write (design notes "Routing", spec "Host requirements"): not needed and not possible.
   With all=1 and every interface=1 (strict), replies on the egress bridge still pass, because the
   kernel's reverse-path lookup uses the forward route's output device (the source bridge) as iif, so
   it matches rule `from <ip> iif <sourceBridge> lookup <table>` and finds the egress bridge; without
   that rule the same check fails (EINVAL). And the agent can't write it: /proc/sys is read-only in a
   non-privileged container even with NET_ADMIN and host networking (EROFS under Podman; Docker's
   default readonly paths are the same), so the step would throw and roll back every egress commit.
   Drop the write (at most report the values); verify on Ubuntu and Debian kernels in the real spike.
2. The firewall agent image has busybox `ip` only: no `-batch`, table ids limited to 0..255
   (`invalid argument '52000' to 'table ID'`). The agent ticket must add `iproute2` to the runner
   stage of `deploy/app/Dockerfile` (busybox does handle `iif`, `priority`, `suppress_prefixlength`).
3. A missing egress bridge: `ip route replace default via <gw> dev <bridge>` fails (`can't find
   device`), so under "a failed step throws" one missing bridge fails the whole reconcile for every
   device, and the rollback hits the same error. The kernel also deletes the via route when the bridge
   is deleted and doesn't restore it when the network is re-created. Suggest: for a policy whose bridge
   is missing install only the unreachable default (fail closed) and report; reconcile again when the
   orchestrator re-creates an egress network.
4. Reply path inside the VPN container: VPNs that send everything without their fwmark to a tunnel
   table (wg-quick/gluetun style) and have no rule for the egress subnet route replies to the egress
   host IP into the tunnel: no connectivity, while the design's health check
   (`ip route get 1.1.1.1 from <EGRESS_HOST_IP> iif <egress>`) still says `tunnel`. A
   `lookup main suppress_prefixlength 0` rule (wg-quick) or an adapter rule
   `to <EGRESS_SUBNET> lookup main` at a low priority fixes it. Suggest the adapter installs and
   restores that rule and its health also checks `ip route get <EGRESS_HOST_IP> from 1.1.1.1 iif
   <tunnel dev>` resolves to the egress interface. Real gluetun behaviour (network attached after
   start) is in the checklist.
5. Path MTU: when the VPN's OUTPUT policy drops without a related accept, the gateway's ICMP
   fragmentation-needed is dropped and TCP uploads larger than the tunnel MTU stall. With a related
   accept they work. Clamping only the device's SYN (`-i egress --clamp-mss-to-pmtu`) doesn't help;
   also clamping the SYN-ACK (`-o egress --set-mss <tunnel MTU - 40>`) does. Suggest the adapter adds
   an OUTPUT accept for related ICMP out of the egress interface (restored by the loop), or both clamps.
6. nftables adapter: an `accept` in `table inet rebroid_fw` (priority -1) can't override another base
   chain's drop. Fine for netavark without isolation (lab: works), but `detectAdapter` also picks
   nftables on Docker's nftables backend (no DOCKER-USER), which isolates networks: routed traffic is
   dropped (fails closed, feature broken). That combination should be reported unavailable.
7. "Local addresses always connect directly" (story 23) holds only for destinations with a specific
   route in the host's main table. A private address the host reaches only via its default route
   (e.g. 10.99.0.1, a VPN provider's internal DNS) goes through the gateway. Not a leak; wording only.
8. Drift: rules removed by something else (e.g. systemd-networkd's default
   `ManageForeignRoutingPolicyRules=yes`) leave routed devices offline (fail closed) until the next
   commit or agent restart. Consider a periodic drift check in the agent. In the checklist.

Not tested in the lab: IPv6 (`REBROID_FW6`), real Docker/Podman bridges and `/sys/class/net` in a
real container (lab remounted sysfs in a private mount namespace; MAC lookup worked), Docker's
embedded DNS, real gluetun, ReDroid, ADB/display, packet capture with tcpdump, Ubuntu/Debian defaults.

The real spike is still owed: run `apps/egress-adapter/README.md#manual-verification` on a native
Linux host (Ubuntu LTS and Debian stable, rootful Docker; also rootful Podman) with the test stack,
gluetun and two ReDroid devices, never on a host with a deployment.

## Answer

Built: `apps/egress-adapter/README.md` with only a `## Manual verification` section (commit
78e9c262 on `worktree-agent-a1ffb02feafeda16e`), covering shared exit, local traffic/ADB/display,
DNS, fail-closed cases with uplink capture, gluetun reconnect and recreate, reply path, tunnel
fallback, path MTU, rp_filter on Ubuntu/Debian, isolation, restore, live-switch timing and engines.
Lab results and contradictions are under `## Comments`. The spec was not edited (coordinator to carry
contradictions 1-8 into spec/design notes and add the "real spike still owed" comment).
