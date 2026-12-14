# Egress gateways

An egress gateway sends a device's internet traffic through a VPN container you already run, such as [gluetun](https://github.com/qdm12/gluetun), instead of the server's own connection. Any number of devices can share a gateway, and they share its exit IP. Rebroid doesn't need to know which VPN the container runs.

If the gateway, its tunnel or the host rules are missing, a routed device has no internet. It never falls back to the server's connection.

What a gateway doesn't cover:

- ADB, the live screen and other Rebroid services always connect directly.
- Local addresses on networks this server is attached to connect directly. A private address the server reaches only through its default route goes through the gateway.
- Routed devices have no IPv6.
- Traffic Rebroid itself makes, such as image pulls and APK installs, never uses a gateway.

For a plain HTTP proxy you don't need a gateway. See [HTTP proxies](#http-proxies).

## Host requirements

- The [firewall agent](deployment.md#components), with **Firewall enforcement** and **Egress gateways** turned on under **Administration → Features & integrations → Feature management**.
- A rootful engine on the host itself: Docker with its default iptables firewall backend, or Podman with Netavark. Rootless engines, Docker Desktop and Docker's nftables firewall backend are not supported.
- The adapter image, which Rebroid pulls from `ghcr.io/maeek/rebroid/egress-adapter` when the first gateway starts. On a host without internet access, [load it](deployment.md#offline-hosts) with the other images, or set [`EGRESS_ADAPTER_IMAGE`](configuration.md) to an image the host can reach.
- The `xt_TCPMSS` kernel module, which the gateway's router uses. Most kernels load it on demand. Otherwise load it and keep it loaded after a reboot:

  ```bash
  sudo modprobe xt_TCPMSS
  echo xt_TCPMSS | sudo tee /etc/modules-load.d/rebroid-egress.conf
  ```

When something is missing, **Administration → Networking → Egress gateways** says the feature is unavailable and why.

## Set up a VPN container

Run the VPN container on the same host as Rebroid, in its own Compose project, on an ordinary bridge network. Containers that use the host network or another container's network can't back a gateway. A minimal gluetun service, with your provider's settings in `gluetun.env` as described in the [gluetun wiki](https://github.com/qdm12/gluetun-wiki):

```yaml
services:
  gluetun:
    image: qmcgaw/gluetun
    container_name: vpn-sweden
    cap_add: [NET_ADMIN]
    devices: [/dev/net/tun:/dev/net/tun]
    env_file: gluetun.env
    restart: unless-stopped
```

The VPN's tunnel must be the container's default route, which is how gluetun and most VPN containers work. Keep the VPN's own kill switch on.

### OpenVPN containers that route every address

Some OpenVPN setups route all traffic through the tunnel with two routes, `0.0.0.0/1` and `128.0.0.0/1`. While that tunnel is up, Docker refuses to attach another network to the container, and the gateway shows **Setup required**.

Choose **Attach for me…** on the notice, in the gateway's details or in its menu. Rebroid moves the tunnel's covering routes aside for a moment, attaches the network and puts the routes back. Nothing restarts and the VPN stays connected. If that doesn't work, Rebroid offers to stop the VPN container, attach the network and start it again instead. That drops the VPN for a moment, so Rebroid lists the containers that share its network (`network_mode: service:…`) and restarts the running ones afterwards. Any it couldn't restart are named in the result.

Docker keeps the network attached across restarts, but recreating the container, for example with `docker compose up`, drops it. Turn on **Keep attached** in the confirmation or under **Edit…** and Rebroid attaches it again whenever the VPN container is recreated or restarted without the network. It tries without a restart first. **If that doesn't work, Rebroid restarts the VPN container and the running containers that share its network, without asking.** Leave Keep attached off if those containers must not restart on their own.

Keep attached is off by default. Turning it on restarts nothing at once. In the confirmation, it is saved only if the attach works; cancelling the restart prompt saves nothing. After 3 failed attempts in a row, the gateway shows **Failing** until you use **Attach for me…** or the container is recreated or restarted.

If an attach or rebuild takes too long, the confirmation says it may still be finishing and shows the gateway's current state. Check that state before you try again.

If Rebroid can't put the tunnel's routes back, the gateway shows **Failing**, says so and stops retrying. Restart the VPN container to restore its routes, then use **Attach for me…** again.

To attach the network without Rebroid, declare it in the container's compose file. The gateway's details show this under **Or declare it in your compose file**, with its network name and address, ready to copy. While egress gateways are unavailable, **Attach for me…** is hidden and the details show the compose change directly:

```yaml
services:
  surfshark:
    networks:
      network0: {}
      rebroid-egress-0809559347ac:
        ipv4_address: 172.23.0.2

networks:
  rebroid-egress-0809559347ac:
    external: true
```

Keep the networks the service already lists; `default` stands for the project network it joins when it lists none. Then recreate the container, for example with `docker compose up -d surfshark`. If you delete the gateway, its egress network goes too, so remove it from the compose file before the container is next recreated.

## Add a gateway

Platform administrators manage gateways.

1. Open **Administration → Networking → Egress gateways → Add gateway**.
2. Name it, for example after its exit country, and choose the running VPN container. Rebroid's own containers and containers that already back a gateway aren't listed.
3. Wait until the gateway shows **Connected**, then choose **Test connection** from its menu to see the exit IP and country.

Rebroid attaches the container to a new egress network and starts a small router container in its network namespace. The router only forwards device traffic out of the tunnel and has no access to files or secrets. Rebroid finds the container by name, so it keeps working after you restart or recreate the container under the same name; a replaced container is recorded in the audit log.

The exit IP test asks `https://ipinfo.io/json` through the tunnel, only when you choose **Test connection**. Set `EGRESS_EXIT_IP_URL` to use another service; see [Configuration](configuration.md#devices).

To move a gateway to another VPN container, choose **Edit…** from its menu and pick the container. Rebroid detaches the previous container and attaches the new one to the same egress network with the same address. Devices on the gateway have no internet until the new container connects; they never fall back to a direct route.

**Rebuild…** in a gateway's menu or details removes its router, recreates its egress network if the network's settings are wrong, attaches the VPN container again and starts a new router. Use it when a gateway stays **Failing** or **Tunnel down** after the VPN works again. Devices on the gateway have no internet for a moment. If the tunnel refuses the network, Rebroid asks before it restarts anything: choose **Restart and rebuild** to allow it.

Deleting a gateway removes its egress network and router. The VPN container keeps running. Rebroid refuses to delete a gateway that devices use and lists them. Deleting doesn't wait for a gateway that is still connecting: Rebroid stops trying and removes what is left in the background. At startup, and after a gateway is deleted or moved, Rebroid also removes egress networks it created that no gateway uses any more, after disconnecting their containers. It never touches other networks.

## Route a device

On a device's **Network** tab, choose **Internet route → Through an egress gateway**, pick a gateway and save. The new route applies at once, without a restart, and open connections drop. The create form has the same choice, set to **Direct** by default. A routed device shows a key icon on **Devices** and its route on its overview.

Changing the route needs the **Configure egress** and **Use egress gateways** permissions. The route stays through Recreate and profile changes; a clone starts Direct. External devices can't use a gateway.

The network access mode still applies. With **Approved destinations only** and only local addresses allowed, the gateway carries no traffic.

Workflows can switch a device's gateway with the **Set egress gateway** step. The switch lasts for the run: Rebroid puts the previous route back when the run ends, is cancelled or is interrupted by a restart. The step needs the **Manage automation network policy** and **Use egress gateways** permissions.

## Gateway states

| State                 | Meaning                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Connected**         | The VPN container runs and its router forwards through the tunnel. Devices have internet.                                               |
| **Reconnecting**      | The router is starting, or became unhealthy less than 30 seconds ago. Devices have no internet.                                         |
| **Container stopped** | No running container has the gateway's container name. Devices have no internet until it runs.                                          |
| **Tunnel down**       | The container runs, but the tunnel or the router has been unhealthy for 30 seconds or more. Devices have no internet.                   |
| **Setup required**    | Docker can't attach the egress network to the running container. See [OpenVPN containers that route every address](#openvpn-containers-that-route-every-address). |
| **Failing**           | Rebroid couldn't attach the container or start or keep the router running. It retries, waiting longer each time, up to 5 minutes, unless the reason says it stopped. |

Every state other than **Connected** comes with a reason: what is happening and what to do next. It shows in the gateway's row, and in full when you open the gateway. A device whose gateway isn't connected still starts, with a warning, and its **Network** tab says why it has no internet.

## Troubleshooting

**The gateway shows Failing.** Open it to read the reason. When the router keeps stopping, the reason includes its exit code and last log lines.

**The gateway stays Tunnel down.** Check the VPN container's logs first. Then read the router's log, which names what is wrong:

```bash
docker ps -a --filter label=com.rebroid.component=egress-adapter
docker logs <router container>
```

- `forwarding=false`: the VPN container doesn't forward packets. Add `sysctls: [net.ipv4.ip_forward=1]` to its service and recreate it.
- `route=docker` or `route=none`: the tunnel isn't up, or the container's default route doesn't use it.
- `replyRoute=false`: the VPN container's own routing sends replies for devices into the tunnel. Restart the VPN container.
- `rules=false`: the router could not install its rules. The lines before it say why; a missing TCPMSS target means `xt_TCPMSS` isn't loaded (see [Host requirements](#host-requirements)).

**Test connection fails.** The gateway must be **Connected**, and the exit IP service must be reachable through the tunnel. **Error details** in the failure message show the error code and a reference to find it in the logs.

**A routed device can't resolve names.** Routed devices can't use your local or Docker's DNS resolvers. ReDroid uses `8.8.8.8` unless its runtime arguments set another resolver; if they do, use a public one.

**Routed devices lose internet after a network service restart.** Some network managers, such as systemd-networkd, remove routing rules they didn't create. The firewall agent puts them back within 30 seconds. To keep them, set `ManageForeignRoutingPolicyRules=no` in `/etc/systemd/networkd.conf`.

**Turning off Firewall enforcement or Egress gateways is refused.** Set the listed devices to **Direct** first. Turning off Firewall enforcement also turns off Egress gateways.

## HTTP proxies

ReDroid can send apps' HTTP traffic through a proxy with boot arguments. Add them under **Runtime arguments → Additional ReDroid arguments** when you create the device, or to the runtime arguments on its **Configuration** tab. While ReDroid containers run privileged, only administrators can change these arguments.

```text
androidboot.redroid_net_proxy_type=static
androidboot.redroid_net_proxy_host=192.168.1.20
androidboot.redroid_net_proxy_port=3128
```

`androidboot.redroid_net_proxy_exclude_list` takes hosts that bypass the proxy, separated by commas. Apps can ignore the proxy, and UDP and DNS don't use it, so use a gateway when traffic must not leave directly. A proxy on your LAN must also be allowed by the device's [network access](user-guide.md#outbound-network-access).
