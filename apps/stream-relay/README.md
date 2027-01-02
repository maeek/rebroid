# Stream relay

Opens connections from the host's network for the orchestrator, which is not part of the networks behind it.
It runs without privileges, engine socket or stored secrets and listens only on a Unix socket.
Every route but the health check needs the shared secret.

| Route                                            | Connects to                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `GET /v1/health`                                 | Nothing                                                                        |
| `PUT /v1/workspaces/tokens`                      | A container workspace, to set its session tokens                               |
| `POST /v1/workspaces/upload`                     | A container workspace, to upload a file                                        |
| `GET /v1/workspaces/screenshot`                  | A container workspace, for a PNG of its screen                                 |
| `GET /v1/workspaces/files?path=`                 | A container workspace, for the entries of a folder it shares                   |
| `GET /v1/workspaces/file?path=`                  | A container workspace, to download a file from there                           |
| `GET /v1/workspaces/stream` (WebSocket)          | The stream of a container workspace                                            |
| `GET /v1/guests/rdp?address=` (`rebroid-tcp`)    | Port 3389 of a virtual machine                                                 |
| `GET /v1/remote/tcp?host=&port=` (`rebroid-tcp`) | Any port of a host that a user chose, or of a virtual machine for another port |

An upgrade to `rebroid-tcp` gives raw bytes in both directions.
Remote hosts have 64 places of their own; everything else shares 128.

## What it connects to

These checks are the only thing between a caller and the host's network ([targets.ts](../../packages/core/src/relay/targets.ts)).
They read the host's interfaces for every request.

- **A workspace** must be a container's address in `WORKSPACE_SUBNETS`.
- **A virtual machine** must be a literal unicast address.
  Loopback, link-local and multicast addresses, those of the host itself and those in `WORKSPACE_SUBNETS` are refused.
- **A remote host** follows the rules of a virtual machine.
  Also refused are cloud metadata services, IPv6 addresses that embed an IPv4 address, and the networks of the engine's containers.
  With `serverPort=`, that one port of this host itself is allowed, at its addresses other than loopback and those in networks of containers.
  The orchestrator sends it for SSH only, while an administrator allows it.

A remote host may be a name.
The relay looks it up itself, for at most 3 seconds, drops the refused addresses of the first eight and dials up to three of the others within 12 seconds.
It dials the address it checked, never the name.
The caller learns only `target_refused`, also for a name that does not exist, or `target_unreachable`.

**Container networks are recognised by the name of their bridge:** `docker0`, `docker_gwbridge`, `br-` with 12 hexadecimal digits, `rbeg<n>`, `podman<n>` and `cni-podman<n>` ([container-bridges.ts](../../packages/core/src/relay/container-bridges.ts)).
A network with a bridge name of its own (`com.docker.network.bridge.name`) is not recognised, so its containers can be reached as remote hosts.
Bridges of the LAN, such as `br0`, and libvirt's networks stay reachable, except for the host's own addresses on them.

## Development

Follow the [local setup](../../CONTRIBUTING.md#local-development), then run `./apps/stream-relay/dev.sh` from the repository root.

```bash
pnpm --filter rebroid-stream-relay typecheck
pnpm vitest run apps/stream-relay
```
