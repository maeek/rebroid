# Egress gateways

An egress gateway sends the internet traffic of an Android device or a [container](user-guide.md#workspaces) through a VPN container you already run, such as [gluetun](https://github.com/qdm12/gluetun), instead of the server's own connection.
Devices that share a gateway share its exit IP.
Any VPN works, as long as it runs in a container.

While the gateway or its tunnel is down, a device that uses it has no internet.
It never falls back to the server's connection.

What a gateway doesn't cover:

- Virtual machines and external devices can't use one.
- ADB, the live screen and other Rebroid services always connect directly.
- Addresses on networks this server is attached to connect directly.
  Other private addresses go through the gateway.
- Devices that use a gateway have no IPv6.
- Traffic Rebroid itself makes, such as image pulls, never uses a gateway.

For a plain HTTP proxy you don't need a gateway.
See [HTTP proxies](#http-proxies).

## Host requirements

- The [firewall agent](deployment.md#components), with **Firewall enforcement** and **Egress gateways** turned on under **Administration → System → Features**.
- A rootful engine on the host itself: Docker with its default iptables firewall backend, or Podman with Netavark.
  Rootless engines, Docker Desktop and Docker's nftables firewall backend are not supported.
- The `egress-adapter` image, which Rebroid downloads when the first gateway starts.
  On a host without internet access, [load it](deployment.md#offline-hosts) with the other images, or set [`EGRESS_ADAPTER_IMAGE`](configuration.md#devices).
- The `xt_TCPMSS` kernel module.
  Most kernels load it on demand.
  Otherwise load it and keep it loaded after a reboot:

  ```bash
  sudo modprobe xt_TCPMSS
  echo xt_TCPMSS | sudo tee /etc/modules-load.d/rebroid-egress.conf
  ```

When something is missing, **Administration → Networking → Egress gateways** says the feature is unavailable and why.

## Set up a VPN container

Run the VPN container on the same host as Rebroid, in its own Compose project, on an ordinary bridge network.
Containers that use the host network or another container's network can't be a gateway.
A minimal gluetun service, with your provider's settings in `gluetun.env` as described in the [gluetun wiki](https://github.com/qdm12/gluetun-wiki):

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

The VPN's tunnel must be the container's default route, which is how gluetun and most VPN containers work.
Keep the VPN's own kill switch on.

### OpenVPN containers that route every address

Some OpenVPN setups route all traffic through the tunnel with two routes, `0.0.0.0/1` and `128.0.0.0/1`.
While that tunnel is up, Docker refuses to attach another network to the container, and the gateway shows **Setup required**.
Choose **Complete setup**, then one of two ways.

**Attach for me.** Rebroid changes the tunnel's routes for a moment and attaches the network.
Nothing restarts and the VPN stays connected.
If that doesn't work, Rebroid offers **Restart and attach**, which drops the VPN for a moment.
It lists the containers that share the VPN container's network (`network_mode: service:…`) and restarts the running ones too.
This choice is off while the page says that egress gateways are unavailable.

**Attach manually.** Rebroid shows the change to your compose file, ready to copy.
It looks like this:

```yaml
services:
  surfshark:
    networks:
      default: {}
      rebroid-egress-0809559347ac:
        ipv4_address: 172.23.0.2
networks:
  rebroid-egress-0809559347ac:
    external: true
```

Keep the networks the service already lists.
`default` stands for the project network it joins when it lists none.
Then recreate the container, for example with `docker compose up -d surfshark`.
If you delete the gateway, its network goes too, so remove it from the compose file.

#### Keep attached

Docker keeps the network attached across restarts, but recreating the container, for example with `docker compose up`, drops it.
Turn on **Keep attached** when you attach the network or under **Edit gateway**, and Rebroid attaches it again by itself.
It is off by default.

**If attaching without a restart doesn't work, Rebroid then restarts the VPN container and the running containers that share its network, without asking.** Leave **Keep attached** off if they must not restart on their own.

After 3 failed attempts in a row, the gateway shows **Failing** until you use **Attach for me** or the container is recreated or restarted.

If Rebroid can't put the tunnel's routes back, the gateway shows **Failing**, says so and stops retrying.
Restart the VPN container to restore its routes, then use **Attach for me** again.

## Add a gateway

Only administrators manage gateways.

1. Open **Administration → Networking → Egress gateways → Add gateway**.
2. Name it, for example after its exit country, and choose the running VPN container.
   Rebroid's own containers and containers that are already a gateway aren't listed.
3. Wait until the gateway shows **Connected**, then choose **Test connection** from its menu to see the exit IP and country.

Rebroid attaches the container to a new network and starts a small container beside it, the egress adapter, which forwards the traffic of devices into the tunnel.
Rebroid finds the VPN container by name, so you can restart or recreate it under the same name.

**Test connection** asks `https://ipinfo.io/json` through the tunnel.
Set [`EGRESS_EXIT_IP_URL`](configuration.md#devices) to use another service.

The menu of a gateway's row has the other actions:

- **Edit gateway** renames it or moves it to another VPN container.
  Devices on the gateway have no internet until the new container connects.
- **Rebuild gateway** attaches the VPN container again and starts a new adapter.
  Use it when a gateway stays **Failing** or **Tunnel down** after the VPN works again.
  Devices on the gateway have no internet for a moment.
  Rebroid asks before it restarts the VPN container: choose **Restart and rebuild** to allow it.
- **Delete gateway** removes its network and adapter.
  The VPN container keeps running.
  A gateway that devices use can't be deleted, and Rebroid lists those devices.

If attaching or rebuilding takes too long, the dialog says it may still be finishing.
Check the state it shows before you try again.

## Route a device

On a device's **Network** tab, choose **Through an egress gateway** under **Internet route**, pick a gateway and save.
The new route applies at once, without a restart, and open connections drop.
You can also choose it when you create a device; the default is **Direct**.
A device that uses a gateway shows a key icon on **Machines**.

Changing the route needs the permissions **Android devices: Change network access** and **Android devices: Use egress gateways**.
The route stays when you recreate the runtime or change the profile.
A clone starts with **Direct**.

The device's [network access](user-guide.md#outbound-network-access) still applies.
With **Approved destinations only** and only local addresses allowed, nothing goes through the gateway.

Workflows can switch a device's gateway with the **Set egress gateway** step.
Rebroid puts the previous route back when the run ends, also after a cancel or a restart.
The step needs the permissions **Workflows and AI: Change network access in steps**, **Android devices: Change network access** and **Android devices: Use egress gateways**.

## Gateway states

| State                 | Meaning                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Connected**         | Devices have internet through the tunnel. In every other state they have none.                                                                                   |
| **Reconnecting**      | The adapter is starting, or lost the tunnel less than 30 seconds ago.                                                                                            |
| **Container stopped** | No running container has the gateway's container name.                                                                                                           |
| **Tunnel down**       | The container runs, but the tunnel or the adapter has not worked for 30 seconds or more.                                                                         |
| **Setup required**    | Docker can't attach the network to the running container. See [OpenVPN containers that route every address](#openvpn-containers-that-route-every-address).       |
| **Failing**           | Rebroid couldn't attach the container or keep the adapter running. It retries, waiting up to 5 minutes between attempts, unless the reason says that it stopped. |

The gateway's row and details say what is wrong and what to do next.
A device whose gateway isn't connected still starts, and its **Network** tab says why it has no internet.

## Troubleshooting

**The gateway shows Failing.** Open it to read the reason.

**The gateway stays Tunnel down.** Check the VPN container's logs first.
Then read the adapter's log on the host:

```bash
docker ps -a --filter label=com.rebroid.component=egress-adapter
docker logs <adapter container>
```

- `forwarding=false`: the VPN container doesn't forward packets.
  Add `sysctls: [net.ipv4.ip_forward=1]` to its service and recreate the container.
- `route=docker` or `route=none`: the tunnel isn't up, or the container's default route doesn't use it.
- `replyRoute=false`: the VPN container sends replies for devices into the tunnel.
  Restart it.
- `rules=false`: the adapter could not install its rules.
  The lines before it say why; a missing TCPMSS target means `xt_TCPMSS` isn't loaded (see [Host requirements](#host-requirements)).

**Test connection fails.** The gateway must be **Connected**, and the exit IP service must be reachable through the tunnel.
**Error details** in the failure message show the error code and a reference to find it in the logs.

**A device on a gateway can't resolve names.** It can't use a DNS server on your network or Docker's.
ReDroid uses `8.8.8.8` unless its runtime arguments set another one.
If they do, use a public one.

**Devices lose internet after a network service restarts.** Some network managers, such as systemd-networkd, remove routing rules they didn't create.
The firewall agent puts them back within 30 seconds.
To keep them, set `ManageForeignRoutingPolicyRules=no` in `/etc/systemd/networkd.conf`.

**Turning off Firewall enforcement or Egress gateways is refused.** Set the listed devices to **Direct** first.
Turning off Firewall enforcement also turns off Egress gateways.

## HTTP proxies

ReDroid can send apps' HTTP traffic through a proxy with boot arguments.
Add them under **Runtime arguments → Additional ReDroid arguments** when you create the device, or under **Runtime arguments** on its **Configuration** tab.
While Android containers run privileged, only administrators can change these arguments.

```text
androidboot.redroid_net_proxy_type=static
androidboot.redroid_net_proxy_host=192.168.1.20
androidboot.redroid_net_proxy_port=3128
```

`androidboot.redroid_net_proxy_exclude_list` takes hosts that bypass the proxy, separated by commas.
Apps can ignore the proxy, and UDP and DNS don't use it, so use a gateway when traffic must not leave directly.
A proxy on your LAN must also be allowed by the device's network access.
